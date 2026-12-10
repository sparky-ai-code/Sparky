/**
 * Composition root for Commander automation: triggers, the inbox turn path,
 * the output judge, activity logging, and chat escalations, wired together.
 *
 * `makeCommanderAutomation` builds the pieces from their ports. It does not
 * touch the server, so it stays testable. `startCommanderAutomation` forks one
 * fiber that feeds every orchestration domain event to the inbox and the
 * trigger engine.
 *
 * Background threads are not created here. Hidden background threads need the
 * data-model flag from agent A, so `createBackgroundThread` fails loudly until
 * that exists. Triggers that watch existing threads, and inbox turns, work now.
 *
 * @module commander/commanderAutomation
 */
import {
  DEFAULT_PROVIDER_INTERACTION_MODE,
  type CommandId,
  type ThreadId,
  type CommanderActivityEntry,
  type ModelSelection,
  type OrchestrationCommand,
  type OrchestrationEvent,
  type ProjectId,
  type RuntimeMode,
} from "@sparky/contracts";
import * as Effect from "effect/Effect";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";

import { makeAgentStatusReporter, makeCommanderWakeGate, INBOX_WAKE_TEXT } from "./agentStatusWatch.ts";
import { makeBackgroundRunner } from "./backgroundRunner.ts";
import { makeCommanderChat } from "./commanderChat.ts";
import { makeFinishedTagReporter } from "./finishedTag.ts";
import { makeCommanderInboxRunner } from "./commanderInboxRunner.ts";
import { makeStartCommanderTurn, makeReportToInbox } from "./commanderTurnPort.ts";
import type { CommanderLifecycleHooks } from "./commanderStore.ts";
/** Judge for one Commander. The Commander id is already bound by `judgeFor`. */
export type CommanderJudge = (input: {
  readonly goal: string;
  readonly output: string;
}) => Promise<{ readonly matchesGoal: boolean }>;
import { makeTriggerEngine } from "./triggerEngine.ts";
import type { TriggerStore } from "./triggerStore.ts";
import type { TriggerActivityEntry } from "./triggerRunner.ts";

/** Maps one trigger outcome to a row for the Commander's activity log (spec section 9). */
export function toCommanderActivityEntry(
  entry: TriggerActivityEntry,
): Omit<CommanderActivityEntry, "id" | "recordedAt"> {
  const matched =
    entry.resolution === "matched" ? true : entry.resolution === "failed" ? false : undefined;
  return {
    kind: "background-thread",
    request: entry.triggerName,
    backgroundThreadId: entry.threadId,
    finishedAt: entry.finishedAt,
    ...(matched === undefined ? {} : { matched }),
    silentRetries: entry.silentRetries,
    escalated: entry.escalated,
    ...(entry.resolution === "errored"
      ? { note: "The background thread ended with an error." }
      : {}),
  };
}

export interface CommanderAutomationInput {
  readonly triggers: TriggerStore;
  /** Appends to the Commander's activity log. The store is keyed by the Commander thread id. */
  readonly activityLog: {
    readonly appendActivity: (
      commanderId: string,
      entry: Omit<CommanderActivityEntry, "id" | "recordedAt">,
    ) => Promise<unknown>;
  };
  /** Sends an orchestration command. Used for turns, chat posts, and thread commands. */
  readonly dispatch: (command: OrchestrationCommand) => Promise<unknown>;
  /** Judge for one Commander, built on that Commander's own model. */
  readonly judgeFor: (commanderId: string) => CommanderJudge;
  /** The Commander thread's project, model, and runtime mode. Background threads inherit them. */
  readonly commanderThread: (commanderId: string) => Promise<{
    readonly projectId: string;
    readonly modelSelection: ModelSelection;
    readonly runtimeMode: RuntimeMode;
  }>;
  /** The Commander's hidden inbox: writes an entry, and reads back the entries for finished tags. */
  readonly agentInbox: {
    readonly enqueue: (input: { readonly commanderId: string; readonly threadId: string; readonly text: string }) => Promise<void>;
    readonly takeQueuedMessage: (threadId: string, commanderId: string) => boolean;
    readonly forgetQueuedMessages: (threadId: string) => void;
  };
  readonly newId: () => string;
  /** Current time as an ISO-8601 string. */
  readonly now: () => string;
}

export interface CommanderAutomation {
  /** Feed one orchestration event to the inbox, the agent watch and the trigger engine. */
  readonly handleOrchestrationEvent: (event: OrchestrationEvent) => Promise<void>;
  /**
   * Start a Commander turn that reads its inbox, once the Commander is idle.
   * Call it when a message lands in the inbox from outside the automation.
   */
  readonly wakeCommander: (commanderId: string) => void;
  readonly hooks: CommanderLifecycleHooks;
}

export function makeCommanderAutomation(input: CommanderAutomationInput): CommanderAutomation {
  const startTurn = makeStartCommanderTurn({
    dispatch: input.dispatch,
    newCommandId: input.newId,
    now: input.now,
  });

  const inbox = makeCommanderInboxRunner({
    startCommanderTurn: startTurn,
    appendActivity: (commanderId, entry) => input.activityLog.appendActivity(commanderId, entry),
  });

  // A wake reads the inbox in a hidden turn. It never starts while the Commander is running.
  const wakeGate = makeCommanderWakeGate({
    start: (commanderId) =>
      inbox.send(commanderId, {
        messageId: input.newId(),
        source: "inbox",
        summary: "Inbox wake",
        text: INBOX_WAKE_TEXT,
      }),
  });

  // A finished background turn, a failure, or a block writes one inbox entry, then wakes the Commander.
  const writeInbox = async (report: { readonly commanderId: string; readonly threadId: string; readonly text: string }) => {
    await input.agentInbox.enqueue(report);
    wakeGate.requestWake(report.commanderId);
  };
  const finishedTag = makeFinishedTagReporter({
    ownerOf: (threadId) => input.triggers.backgroundOwner(threadId),
    enqueue: writeInbox,
    takeQueuedMessage: input.agentInbox.takeQueuedMessage,
    forgetQueuedMessages: input.agentInbox.forgetQueuedMessages,
    onError: () => undefined,
  });
  const statusReporter = makeAgentStatusReporter({
    ownerOf: (threadId) => input.triggers.backgroundOwner(threadId),
    enqueue: writeInbox,
    onError: () => undefined,
  });

  const background = makeBackgroundRunner({
    store: input.triggers,
    ports: {
      createBackgroundThread: async ({ threadId, commanderId, title }) => {
        const parent = await input.commanderThread(commanderId);
        await input.dispatch({
          type: "thread.create",
          commandId: input.newId() as CommandId,
          threadId: threadId as ThreadId,
          projectId: parent.projectId as ProjectId,
          title,
          modelSelection: parent.modelSelection,
          runtimeMode: parent.runtimeMode,
          interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
          branch: null,
          worktreePath: null,
          createdAt: input.now(),
          // Background thread: kept out of the thread lists, so it never shows in the sidebar.
          hidden: true,
        } as OrchestrationCommand);
      },
      startTurn: async ({ threadId, text }) => {
        await startTurn({ commanderId: threadId, messageId: input.newId(), text });
      },
      deleteThread: async (threadId) => {
        await input.dispatch({
          type: "thread.delete",
          commandId: input.newId() as CommandId,
          threadId: threadId as ThreadId,
        } as OrchestrationCommand);
      },
      newThreadId: input.newId,
    },
  });

  const chat = makeCommanderChat({
    dispatch: input.dispatch,
    newCommandId: input.newId,
    newEventId: input.newId,
    now: input.now,
  });

  const engine = makeTriggerEngine({
    store: input.triggers,
    background,
    judgeOutput: (judgeInput) =>
      input.judgeFor(judgeInput.commanderId)({ goal: judgeInput.goal, output: judgeInput.output }),
    appendActivity: (entry: TriggerActivityEntry) =>
      input.activityLog.appendActivity(entry.commanderId, toCommanderActivityEntry(entry)),
    reportToInbox: makeReportToInbox(inbox, input.newId),
    showInChat: chat.showInChat,
    now: input.now,
  });

  return {
    handleOrchestrationEvent: async (event) => {
      // Gate first, so it knows whether a Commander is running before anything else reacts.
      wakeGate.observeEvent(event);
      // Inbox next, so a finished Commander turn releases the next queued message before triggers react.
      inbox.handleOrchestrationEvent(event);
      await finishedTag.handleOrchestrationEvent(event);
      await statusReporter.handleOrchestrationEvent(event);
      await engine.handleOrchestrationEvent(event);
    },
    wakeCommander: (commanderId) => wakeGate.requestWake(commanderId),
    hooks: engine.hooks,
  };
}

/**
 * Forks one fiber that feeds every domain event to the automation. Errors in
 * one event are reported and skipped, so the fiber keeps running. The caller
 * provides the event stream, normally `OrchestrationEngineService.streamDomainEvents`.
 */
export const startCommanderAutomation = (input: {
  readonly automation: CommanderAutomation;
  readonly events: Stream.Stream<OrchestrationEvent, never, never>;
  readonly registerHooks: (hooks: Partial<CommanderLifecycleHooks>) => void;
  readonly onError: (cause: unknown, event: OrchestrationEvent) => void;
}): Effect.Effect<void, never, Scope.Scope> =>
  Effect.gen(function* () {
    input.registerHooks(input.automation.hooks);
    yield* Effect.forkScoped(
      Stream.runForEach(input.events, (event) =>
        Effect.promise(() =>
          input.automation.handleOrchestrationEvent(event).catch((cause: unknown) => {
            input.onError(cause, event);
          }),
        ),
      ),
    );
  });
