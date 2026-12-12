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
 * A turn is finished when its session stops running with no active turn, not when
 * an assistant message completes: a provider can finish a preamble before a tool
 * call. A turn ends in error when the session errors. A timeout stops a stuck turn
 * from blocking the queue forever.
 *
 * @module commander/commanderInboxRunner
 */
import type { CommanderActivityEntry, OrchestrationEvent } from "@sparky/contracts";

import { createCommanderInbox, type CommanderInbox, type InboxEvent } from "./inbox.ts";
import { turnSignalFromOrchestration } from "./commanderTurnSignal.ts";

/** How long one inbox turn may run before the message fails and the queue moves on. */
export const INBOX_TURN_TIMEOUT_MS = 10 * 60 * 1000;

export interface CommanderInboxMessage {
  /** Stable id for the message, used to group its status changes in the activity log. */
  readonly messageId: string;
  /** Who sent it: a background thread, a trigger, the settings layer, and so on. */
  readonly source: string;
  /** Short summary for the activity log. */
  readonly summary: string;
  /** Full text sent to the Commander as the turn prompt. */
  readonly text: string;
  /**
   * Set for a wake-up. A wake never starts while another turn runs, because that turn may read
   * the messages first. Once the Commander is idle, `stillNeeded` is checked right before the
   * wake's own turn starts, and the wake is skipped when it returns false (its messages were
   * already read, so no turn and no divider). The wake waits for its own turn: an end that
   * belongs to an earlier turn does not finish it.
   */
  readonly wake?: { readonly stillNeeded: () => Promise<boolean> };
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
  /** Whether this turn has reported running. An end before that belongs to an earlier turn. */
  sawRunning: boolean;
}

export function makeCommanderInboxRunner(ports: CommanderInboxRunnerPorts): CommanderInboxRunner {
  const inboxes = new Map<string, CommanderInbox<CommanderInboxMessage, void>>();
  // One waiting turn per Commander thread. The inbox guarantees at most one message per Commander runs at a time.
  const waiting = new Map<string, PendingTurn>();
  // Commanders whose session is running now. A message can join a turn that is already running,
  // and that turn then never reports running again, so the wait must start out knowing it.
  const runningNow = new Set<string>();
  // Wakes waiting for a Commander to go idle. Each one is called with true when the Commander goes idle,
  // or with false when the wait times out.
  const idleWaiters = new Map<string, Set<(idle: boolean) => void>>();
  const setTimer = ports.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = ports.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));

  // Resolves true once the Commander is not running, or false when it stays busy past the turn timeout.
  const waitUntilIdle = (commanderId: string): Promise<boolean> =>
    new Promise<boolean>((resolve) => {
      const waiters = idleWaiters.get(commanderId) ?? new Set<(idle: boolean) => void>();
      idleWaiters.set(commanderId, waiters);
      let timer: unknown;
      let settled = false;
      const finish = (idle: boolean) => {
        if (settled) return;
        settled = true;
        waiters.delete(finish);
        clearTimer(timer);
        resolve(idle);
      };
      waiters.add(finish);
      timer = setTimer(() => finish(false), INBOX_TURN_TIMEOUT_MS);
    });

  // An own-turn wait starts with no running state, so an end that belongs to an earlier turn cannot finish it.
  const waitForTurnEnd = (commanderId: string, ownTurn: boolean): Promise<void> =>
    new Promise<void>((resolve, reject) => {
      const timer = setTimer(() => {
        waiting.delete(commanderId);
        reject(new Error("The Commander's turn did not finish in time."));
      }, INBOX_TURN_TIMEOUT_MS);
      waiting.set(commanderId, {
        resolve,
        reject,
        timer,
        sawRunning: ownTurn ? false : runningNow.has(commanderId),
      });
    });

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
        if (message.wake) {
          const { stillNeeded } = message.wake;
          // A wake never starts while another turn runs: that turn can read the messages first, and the
          // wake would then start with nothing to read. Wait for idle, then check unread messages again.
          for (;;) {
            if (runningNow.has(commanderId)) {
              if (!(await waitUntilIdle(commanderId))) {
                throw new Error("The Commander stayed busy, so the wake-up was not sent.");
              }
              continue;
            }
            if (!(await stillNeeded())) return;
            // The check is async, so a turn may have started while it ran. Dispatch only when still idle.
            if (!runningNow.has(commanderId)) break;
          }
        }
        const turnEnded = waitForTurnEnd(commanderId, message.wake !== undefined);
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
      const matched = turnSignalFromOrchestration(event);
      if (!matched) return;
      const { signal } = matched;
      if (signal.kind === "running") {
        runningNow.add(matched.threadId);
      } else {
        runningNow.delete(matched.threadId);
        const waiters = idleWaiters.get(matched.threadId);
        if (waiters) {
          idleWaiters.delete(matched.threadId);
          for (const finish of [...waiters]) finish(true);
        }
      }
      const pending = waiting.get(matched.threadId);
      if (!pending) return;
      if (signal.kind === "running") {
        pending.sawRunning = true;
        return;
      }
      if (signal.kind === "ended" && !pending.sawRunning) return;
      waiting.delete(matched.threadId);
      clearTimer(pending.timer);
      if (signal.kind === "errored") {
        pending.reject(new Error(signal.reason));
      } else {
        pending.resolve();
      }
    },

    pendingCount: (commanderId) => inboxes.get(commanderId)?.pendingCount() ?? 0,
  };
}
