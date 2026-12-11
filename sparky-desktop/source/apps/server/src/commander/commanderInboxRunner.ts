// @effect-diagnostics globalTimers:off - The inbox is a promise-based queue driven from Effect.promise; the timer is injectable.
/**
 * Runs each Commander's inbox through its own turn path (spec section 3a).
 *
 * Every Commander gets one serial FIFO inbox (inbox.ts). Handling a message
 * starts one turn on the Commander thread and waits for that thread to finish
 * before the next message starts. A newer message never cuts off the one in
 * progress. Every status change is written to the Commander's activity log so
 * the view can show queued, handling, done, and failed.
 *
 * A turn ends on its authoritative completion: an assistant message that completed,
 * a session that went ready after a turn this runner saw start (a turn with no
 * text), or a session that ended in error or was interrupted. Each turn is tracked
 * by id, so the trailing events of a turn that already ended cannot end the next
 * message's wait. A timeout stops a stuck turn from blocking the queue forever.
 *
 * @module commander/commanderInboxRunner
 */
import type { CommanderActivityEntry, OrchestrationEvent } from "@sparky/contracts";

import { createCommanderInbox, type CommanderInbox, type InboxEvent } from "./inbox.ts";

/** How long one inbox turn may run before the message fails and the queue moves on. */
export const INBOX_TURN_TIMEOUT_MS = 10 * 60 * 1000;

/** Session states that end a turn without a reply. */
const INTERRUPTED_STATES: ReadonlySet<string> = new Set(["interrupted", "stopped"]);

/** How many ended turn ids are remembered, so their late events are ignored. */
const RETIRED_TURN_LIMIT = 500;

export interface CommanderInboxMessage {
  /** Stable id for the message, used to group its status changes in the activity log. */
  readonly messageId: string;
  /** Who sent it: a background thread, a trigger, the settings layer, and so on. */
  readonly source: string;
  /** Short summary for the activity log. */
  readonly summary: string;
  /** Full text sent to the Commander as the turn prompt. */
  readonly text: string;
}

export interface CommanderInboxRunnerPorts {
  /** Start one turn on the Commander thread with this text. Rejects if the turn cannot start. */
  readonly startCommanderTurn: (input: {
    readonly commanderId: string;
    readonly messageId: string;
    readonly text: string;
  }) => Promise<void>;
  /** Append one row to the Commander's activity log. */
  readonly appendActivity: (commanderId: string, entry: Omit<CommanderActivityEntry, "id" | "recordedAt">) => Promise<unknown>;
  /** Timer hooks, injectable for tests. */
  readonly setTimer?: (fn: () => void, ms: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
}

export interface CommanderInboxRunner {
  /** Queue a message for a Commander. Resolves when that message's turn is done. */
  readonly send: (commanderId: string, message: CommanderInboxMessage) => Promise<void>;
  /** Feed orchestration events. Completes the turn a Commander is waiting on, if any. */
  readonly handleOrchestrationEvent: (event: OrchestrationEvent) => void;
  /** Messages waiting for a Commander, not counting the one in progress. */
  readonly pendingCount: (commanderId: string) => number;
}

interface PendingTurn {
  readonly resolve: () => void;
  readonly reject: (error: Error) => void;
  readonly timer: unknown;
}

export function makeCommanderInboxRunner(ports: CommanderInboxRunnerPorts): CommanderInboxRunner {
  const inboxes = new Map<string, CommanderInbox<CommanderInboxMessage, void>>();
  // One waiting turn per Commander thread. The inbox guarantees at most one message per Commander runs at a time.
  const waiting = new Map<string, PendingTurn>();
  const setTimer = ports.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = ports.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));

  const waitForTurnEnd = (commanderId: string): Promise<void> =>
    new Promise<void>((resolve, reject) => {
      const timer = setTimer(() => {
        waiting.delete(commanderId);
        reject(new Error("The Commander's turn did not finish in time."));
      }, INBOX_TURN_TIMEOUT_MS);
      waiting.set(commanderId, { resolve, reject, timer });
    });

  /** Ends the wait for a Commander's turn: rejects with `error` when given, otherwise resolves. */
  const settle = (commanderId: string, error: Error | null) => {
    const pending = waiting.get(commanderId);
    if (!pending) return;
    waiting.delete(commanderId);
    clearTimer(pending.timer);
    if (error) {
      pending.reject(error);
    } else {
      pending.resolve();
    }
  };

  // The turn each Commander thread is running, from its session events. A completion is matched to it.
  const runningTurn = new Map<string, string>();
  // Turns that have ended. Their late events are ignored, so they cannot end the next message's wait.
  const retiredTurns = new Set<string>();

  const retireTurn = (turnId: string) => {
    retiredTurns.add(turnId);
    if (retiredTurns.size <= RETIRED_TURN_LIMIT) return;
    const oldest = retiredTurns.values().next().value;
    if (oldest !== undefined) retiredTurns.delete(oldest);
  };

  /** Ends the turn a thread is running, if the runner saw one start. */
  const endRunningTurn = (threadId: string) => {
    const turnId = runningTurn.get(threadId);
    runningTurn.delete(threadId);
    if (turnId !== undefined) retireTurn(turnId);
  };

  const logStatus = (commanderId: string, message: CommanderInboxMessage, event: InboxEvent<CommanderInboxMessage>) => {
    void ports
      .appendActivity(commanderId, {
        kind: "action",
        request: message.summary,
        silentRetries: 0,
        escalated: event.status === "failed",
        inboxMessageId: message.messageId,
        inboxStatus: event.status,
        ...(event.error ? { note: event.error } : {}),
      })
      .catch(() => undefined);
  };

  const inboxFor = (commanderId: string): CommanderInbox<CommanderInboxMessage, void> => {
    const existing = inboxes.get(commanderId);
    if (existing) return existing;
    const inbox = createCommanderInbox<CommanderInboxMessage, void>({
      handle: async (message) => {
        const turnEnded = waitForTurnEnd(commanderId);
        try {
          await ports.startCommanderTurn({ commanderId, messageId: message.messageId, text: message.text });
        } catch (error) {
          const pending = waiting.get(commanderId);
          if (pending) {
            clearTimer(pending.timer);
            waiting.delete(commanderId);
          }
          // Attach a handler so the abandoned wait never surfaces as an unhandled rejection.
          turnEnded.catch(() => undefined);
          throw error;
        }
        await turnEnded;
      },
      onEvent: (event) => logStatus(commanderId, event.message, event),
    });
    inboxes.set(commanderId, inbox);
    return inbox;
  };

  return {
    send: (commanderId, message) => inboxFor(commanderId).send(message),

    handleOrchestrationEvent: (event) => {
      if (event.type === "thread.session-set") {
        const session = event.payload.session;
        const threadId = String(session.threadId);
        if (session.status === "running" || session.status === "starting") {
          if (session.activeTurnId !== null) runningTurn.set(threadId, String(session.activeTurnId));
          return;
        }
        // A session that stopped without a reply ends the turn too. Without this the queue
        // would wait for the timeout. It is recorded as a failure, because the message was not handled.
        if (INTERRUPTED_STATES.has(session.status)) {
          endRunningTurn(threadId);
          settle(threadId, new Error("The Commander's turn was interrupted before it replied."));
          return;
        }
        if (session.status === "error") {
          endRunningTurn(threadId);
          settle(threadId, new Error(session.lastError ?? "The thread ended with an error."));
          return;
        }
        // A turn that finished with no assistant text: the session goes ready with no active turn.
        // Only a turn this runner saw start counts, so an idle session cannot end the next wait.
        if (session.status === "ready" && session.activeTurnId === null && runningTurn.has(threadId)) {
          endRunningTurn(threadId);
          settle(threadId, null);
        }
        return;
      }
      if (event.type === "thread.message-sent") {
        const payload = event.payload;
        if (payload.role !== "assistant" || payload.streaming) return;
        const threadId = String(payload.threadId);
        const turnId = payload.turnId ? String(payload.turnId) : null;
        // A late completion from a turn that already ended, such as one interrupted before it finished.
        if (turnId !== null && retiredTurns.has(turnId)) return;
        endRunningTurn(threadId);
        if (turnId !== null) retireTurn(turnId);
        settle(threadId, null);
      }
    },

    pendingCount: (commanderId) => inboxes.get(commanderId)?.pendingCount() ?? 0,
  };
}
