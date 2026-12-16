// @effect-diagnostics globalTimers:off - The agent status watch takes its timers from this composition root.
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
import {
  INBOX_WAKE_TEXT,
  agentOutcomeInboxText,
  createAgentStatusWatch,
  makeCommanderWakeGate,
  type AgentSnapshot,
  type AgentStatusWatch,
} from "./agentStatusWatch.ts";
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
import { makeTriggerEngine } from "./triggerEngine.ts";
import { turnSignalFromOrchestration } from "./commanderTurnSignal.ts";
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
    ...(entry.verificationNote
      ? { note: entry.verificationNote }
      : entry.resolution === "errored"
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
  /**
   * The Commander's hidden inbox. Writes one entry. The host must wake the Commander after each
   * write (`wakeCommander`), so every inbox writer uses the same wake path.
   */
  readonly agentInbox: {
    readonly enqueue: (input: { readonly commanderId: string; readonly threadId: string; readonly text: string }) => Promise<void>;
    /** Unread messages waiting for a Commander right now. Reads nothing. */
    readonly pendingCount: (commanderId: string) => Promise<number>;
  };
  /** Reads a background agent's session now. Null when the thread is gone. */
  readonly readAgent: (threadId: string) => Promise<AgentSnapshot | null>;
  /** A terminal observation can settle a keyed assignment, never a progress gap or approval. */
  readonly settleAssignment?: (threadId: string, status: "finished" | "failed") => Promise<void>;
  /** Whether the Commander is still commanded. False once it is un-commanded or deleted. */
  readonly isActiveCommander: (commanderId: string) => Promise<boolean>;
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
  /**
   * Send one hidden turn to a Commander, after its queued messages, and resolve with its
   * reply. Rejects if the turn errors or does not finish in time.
   */
  readonly askCommander: (commanderId: string, text: string) => Promise<string>;
  /** Hand a Commander's running agent watches and pending reports to another Commander (re-command). */
  readonly beginWatchTransfer: (fromCommanderId: string) => void;
  /** Ends a hand-over begun by beginWatchTransfer. A null target means it was rolled back. */
  readonly endWatchTransfer: (fromCommanderId: string, toCommanderId: string | null) => void;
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

  // A wake reads the inbox in a hidden turn. It never starts while the Commander is running.
  // It starts only when the inbox still has unread messages. A wake queued during a running turn
  // can outlive the messages it was for: that turn's sparky_inbox_check reads and clears them.
  // The inbox runner checks again when the wake reaches the front of the Commander's queue, waits
  // for the Commander to be idle, and checks once more right before its turn starts. The wake then
  // waits for its own turn, so one unread message cannot start a second wake, or a wake with nothing to read.
  const wakeGate = makeCommanderWakeGate({
    start: async (commanderId) => {
      const stillNeeded = async () => (await input.agentInbox.pendingCount(commanderId)) > 0;
      if (!(await stillNeeded())) return;
      await inbox.send(commanderId, {
        messageId: input.newId(),
        source: "inbox",
        summary: "Inbox wake",
        text: INBOX_WAKE_TEXT,
        wake: { stillNeeded },
      });
    },
  });

  // An agent outcome goes to the Commander's hidden inbox, out of the user's chat. The host wakes the
  // Commander after every inbox write, so the write itself does not request a wake. One path, no duplicates.
  const writeInbox = (report: { readonly commanderId: string; readonly threadId: string; readonly text: string }) =>
    input.agentInbox.enqueue(report);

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

  // Watches each background agent a Commander starts or messages, and reports finished,
  // blocked and failed agents to that Commander's chat without being asked.
  // Typed, because the isWatchable callback below refers back to it.
  const statusWatch: AgentStatusWatch = createAgentStatusWatch({
    // Ownership is kept after un-command, so a trigger that was still judging can send a late
    // follow-up. Admission (isWatchable) decides whether that owner is watched.
    ownerOf: (threadId) => input.triggers.backgroundOwner(threadId),
    // Only a currently commanded owner is watched, and re-commanding restores that. An owner that
    // is being handed over is also admitted: the old Commander is deactivated before its watches move.
    isWatchable: async (commanderId) =>
      statusWatch.isHandingOver(commanderId) || (await input.isActiveCommander(commanderId)),
    readAgent: input.readAgent,
    report: async ({ commanderId, threadId, outcome }) => {
      // Observations are visible to the user in activity. Never wake the model
      // or suggest a retry when only the worker's progress is uncertain.
      if (outcome.kind === "unknown" || outcome.kind === "resumed") {
        await input.activityLog.appendActivity(commanderId, {
          kind: "action",
          request: outcome.kind === "unknown" ? "Worker status unknown" : "Worker contact restored",
          backgroundThreadId: threadId,
          note: `Thread ${threadId}: ${outcome.reason}`,
          silentRetries: 0,
          escalated: false,
        });
        return;
      }
      if (outcome.kind === "finished" || outcome.kind === "failed") {
        await input.settleAssignment?.(threadId, outcome.kind);
      }
      await writeInbox({ commanderId, threadId, text: agentOutcomeInboxText({ threadId, outcome }) });
    },
    timers: {
      set: (callback, delayMs) => setTimeout(callback, delayMs),
      clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    },
    onError: () => undefined,
  });

  return {
    handleOrchestrationEvent: async (event) => {
      // Gate first, so it knows whether a Commander is running before anything else reacts.
      wakeGate.observeEvent(event);
      // Reply capture and inbox go first, so a finished Commander turn releases the next queued message before triggers react.
      if (event.type === "thread.message-sent" && event.payload.role === "assistant") {
        replies.observeAssistant(
          event.payload.threadId,
          event.payload.messageId,
          event.payload.text,
          event.payload.streaming,
        );
      }
      const turn = turnSignalFromOrchestration(event);
      if (turn) replies.turnSignal(turn.threadId, turn.signal);
      inbox.handleOrchestrationEvent(event);
      await engine.handleOrchestrationEvent(event);
      // A failed status report must not stop the rest of the event's handling.
      await statusWatch.handleOrchestrationEvent(event).catch(() => undefined);
    },
    wakeCommander: (commanderId) => wakeGate.requestWake(commanderId),
    hooks: {
      ...engine.hooks,
      // Un-commanding ends the Commander's status watches and drops their pending reads and posts.
      stopAutomation: async (commanderId) => {
        statusWatch.cancelOwner(commanderId);
        wakeGate.cancelWake(commanderId);
        await engine.hooks.stopAutomation(commanderId);
      },
    },
    beginWatchTransfer: (fromCommanderId) => statusWatch.beginTransfer(fromCommanderId),
    endWatchTransfer: (fromCommanderId, toCommanderId) => statusWatch.endTransfer(fromCommanderId, toCommanderId),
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
