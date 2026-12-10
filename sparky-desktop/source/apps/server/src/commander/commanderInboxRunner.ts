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
 * Finish detection reuses the trigger engine's mapping: an assistant message
 * that completed, or a session that ended in error. A timeout stops a stuck turn
 * from blocking the queue forever.
 *
 * @module commander/commanderInboxRunner
 */
import type { CommanderActivityEntry, OrchestrationEvent } from "@sparky/contracts";

import { createCommanderInbox, type CommanderInbox, type InboxEvent } from "./inbox.ts";
import { finishedEventFromOrchestration } from "./triggerEngine.ts";

/** How long one inbox turn may run before the message fails and the queue moves on. */
export const INBOX_TURN_TIMEOUT_MS = 10 * 60 * 1000;

/** Session states that end a turn without a reply. */
const INTERRUPTED_STATES: ReadonlySet<string> = new Set(["interrupted", "stopped"]);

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
      // A session that stopped without a reply ends the turn too. Without this the queue
      // would wait for the timeout. It is recorded as a failure, because the message was not handled.
      if (event.type === "thread.session-set" && INTERRUPTED_STATES.has(event.payload.session.status)) {
        settle(String(event.payload.session.threadId), new Error("The Commander's turn was interrupted before it replied."));
        return;
      }
      const finished = finishedEventFromOrchestration(event);
      if (!finished) return;
      settle(finished.event.threadId, finished.event.errored ? new Error(finished.event.output) : null);
    },

    pendingCount: (commanderId) => inboxes.get(commanderId)?.pendingCount() ?? 0,
  };
}
