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

import { makeBackgroundRunner } from "./backgroundRunner.ts";
import { makeCommanderChat } from "./commanderChat.ts";
import { makeCommanderInboxRunner } from "./commanderInboxRunner.ts";
import { makeCommanderReplyCapture } from "./commanderReplyCapture.ts";
import { makeStartCommanderTurn, makeReportToInbox } from "./commanderTurnPort.ts";
import type { CommanderLifecycleHooks } from "./commanderStore.ts";
/** Judge for one Commander. The Commander id is already bound by `judgeFor`. */
export type CommanderJudge = (input: {
  readonly goal: string;
  readonly output: string;
}) => Promise<{ readonly matchesGoal: boolean }>;
import { finishedEventFromOrchestration, makeTriggerEngine } from "./triggerEngine.ts";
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
  readonly newId: () => string;
  /** Current time as an ISO-8601 string. */
  readonly now: () => string;
}

export interface CommanderAutomation {
  /** Feed one orchestration event to the inbox and the trigger engine. */
  readonly handleOrchestrationEvent: (event: OrchestrationEvent) => Promise<void>;
  /**
   * Send one hidden turn to a Commander, after its queued messages, and resolve with its
   * reply. Rejects if the turn errors or does not finish in time.
   */
  readonly askCommander: (commanderId: string, text: string) => Promise<string>;
  readonly hooks: CommanderLifecycleHooks;
}

export function makeCommanderAutomation(input: CommanderAutomationInput): CommanderAutomation {
  const startTurn = makeStartCommanderTurn({
    dispatch: input.dispatch,
    newCommandId: input.newId,
    now: input.now,
  });
  const replies = makeCommanderReplyCapture();

  const inbox = makeCommanderInboxRunner({
    startCommanderTurn: async (turn) => {
      replies.turnStarted(turn.commanderId, turn.messageId);
      await startTurn(turn);
    },
    appendActivity: (commanderId, entry) => input.activityLog.appendActivity(commanderId, entry),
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
      // Reply capture and inbox go first, so a finished Commander turn releases the next queued message before triggers react.
      const finished = finishedEventFromOrchestration(event);
      if (finished) {
        replies.replyFinished(finished.event.threadId, finished.event.output, finished.event.errored);
      }
      inbox.handleOrchestrationEvent(event);
      await engine.handleOrchestrationEvent(event);
    },
    askCommander: async (commanderId, text) => {
      const messageId = input.newId();
      const reply = replies.expect(messageId);
      try {
        await inbox.send(commanderId, {
          messageId,
          source: "re-command",
          summary: "Re-command summary",
          text,
        });
      } catch (cause) {
        replies.forget(messageId);
        throw cause;
      }
      return reply;
    },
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
