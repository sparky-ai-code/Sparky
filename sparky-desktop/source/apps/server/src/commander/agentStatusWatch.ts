/**
 * Status watch for a Commander's background agents.
 *
 * Whenever a Commander starts or messages one of its background threads, the
 * thread is watched until it reaches an outcome, without the user asking:
 * - finished: the agent's assistant reply completed,
 * - blocked: the agent asked for approval or for user input,
 * - failed: the session errored or stopped, or it was still running after
 *   MAX_STATUS_CHECKS scheduled checks.
 *
 * Events report finished, blocked and failed right away. Between events, a
 * status check runs every STATUS_CHECK_INTERVAL_MS. It reads the session status
 * and either reports a failure or schedules the next check. A blocked agent is
 * not polled, because it waits for the user.
 *
 * The outcome is posted to the Commander's chat by the caller. Timers, the
 * owner lookup and the thread read are injected, as in memorySchedule.ts.
 *
 * @module commander/agentStatusWatch
 */
import type { OrchestrationEvent } from "@sparky/contracts";

import type { TimerPort } from "./memorySchedule.ts";

/** Time between scheduled status checks while an agent runs. */
export const STATUS_CHECK_INTERVAL_MS = 5 * 60 * 1000;
/** Checks before a still-running agent is reported as failed (12 x 5 min = 1 hour). */
export const MAX_STATUS_CHECKS = 12;

export type AgentOutcome =
  | { readonly kind: "finished"; readonly output: string }
  | { readonly kind: "blocked"; readonly reason: string }
  | { readonly kind: "failed"; readonly reason: string };

/** The parts of an agent's session the status check reads. */
export interface AgentSnapshot {
  /** `OrchestrationSessionStatus` of the agent's session, or null when it has none. */
  readonly sessionStatus: string | null;
  readonly lastError: string | null;
}

/** Session states that mean the agent will not finish on its own. */
const STOPPED_STATES: ReadonlySet<string> = new Set(["error", "stopped", "interrupted"]);

/**
 * What one status check concludes. Null means keep watching.
 * Pure, so the rules are easy to test.
 */
export function outcomeFromSnapshot(snapshot: AgentSnapshot, checks: number): AgentOutcome | null {
  if (snapshot.sessionStatus !== null && STOPPED_STATES.has(snapshot.sessionStatus)) {
    return {
      kind: "failed",
      reason: snapshot.lastError ?? `The agent stopped before it finished (${snapshot.sessionStatus}).`,
    };
  }
  if (checks >= MAX_STATUS_CHECKS) {
    const minutes = (MAX_STATUS_CHECKS * STATUS_CHECK_INTERVAL_MS) / 60_000;
    return { kind: "failed", reason: `It was still running after ${minutes} minutes, so the watch stopped.` };
  }
  return null;
}

export type WatchSignal =
  | { readonly kind: "start" }
  | { readonly kind: "outcome"; readonly outcome: AgentOutcome };

/**
 * Map one orchestration event to a watch signal for its thread, or null when the
 * event does not change the watch. Pure.
 *
 * A user-role message to a background thread means the Commander started or
 * messaged that agent. Background threads are never messaged by a person, so the
 * role alone identifies the Commander's message.
 */
export function watchSignalFromEvent(
  event: OrchestrationEvent,
): { readonly threadId: string; readonly signal: WatchSignal } | null {
  switch (event.type) {
    case "thread.message-sent": {
      const payload = event.payload;
      if (payload.role === "user") {
        return { threadId: payload.threadId, signal: { kind: "start" } };
      }
      if (payload.role === "assistant" && !payload.streaming) {
        return {
          threadId: payload.threadId,
          signal: { kind: "outcome", outcome: { kind: "finished", output: payload.text } },
        };
      }
      return null;
    }
    case "thread.session-set": {
      const session = event.payload.session;
      if (!STOPPED_STATES.has(session.status)) return null;
      const reason = session.lastError ?? `The agent stopped before it finished (${session.status}).`;
      return {
        threadId: event.payload.threadId,
        signal: { kind: "outcome", outcome: { kind: "failed", reason } },
      };
    }
    case "thread.activity-appended": {
      const activity = event.payload.activity;
      if (activity.kind === "approval.requested") {
        return {
          threadId: event.payload.threadId,
          signal: { kind: "outcome", outcome: { kind: "blocked", reason: "It is waiting for your approval." } },
        };
      }
      if (activity.kind === "user-input.requested") {
        return {
          threadId: event.payload.threadId,
          signal: { kind: "outcome", outcome: { kind: "blocked", reason: "It is waiting for your answer." } },
        };
      }
      return null;
    }
    default:
      return null;
  }
}

export interface AgentStatusWatchDeps {
  /** The Commander that owns a background thread, or null for any other thread. */
  readonly ownerOf: (threadId: string) => Promise<string | null>;
  /** Reads the agent's session now. Null when the thread no longer exists. */
  readonly readAgent: (threadId: string) => Promise<AgentSnapshot | null>;
  /** Posts one outcome to the owner's chat. */
  readonly report: (input: {
    readonly commanderId: string;
    readonly threadId: string;
    readonly outcome: AgentOutcome;
  }) => Promise<void>;
  readonly timers: TimerPort;
  readonly onError?: (cause: unknown) => void;
}

interface Watch {
  readonly commanderId: string;
  checks: number;
  timer: unknown;
  blocked: boolean;
}

export interface AgentStatusWatch {
  /** Feed one orchestration event. Non-matching events are ignored. */
  readonly handleOrchestrationEvent: (event: OrchestrationEvent) => Promise<void>;
  /** Whether a thread is currently being watched. */
  readonly isWatching: (threadId: string) => boolean;
}

export function createAgentStatusWatch(deps: AgentStatusWatchDeps): AgentStatusWatch {
  const watches = new Map<string, Watch>();

  const cancelTimer = (watch: Watch) => {
    if (watch.timer !== undefined) {
      deps.timers.clear(watch.timer);
      watch.timer = undefined;
    }
  };

  const schedule = (threadId: string, watch: Watch) => {
    cancelTimer(watch);
    watch.timer = deps.timers.set(() => {
      watch.timer = undefined;
      void check(threadId, watch).catch((cause: unknown) => deps.onError?.(cause));
    }, STATUS_CHECK_INTERVAL_MS);
  };

  const check = async (threadId: string, watch: Watch) => {
    if (watches.get(threadId) !== watch) return;
    watch.checks += 1;
    const snapshot = await deps.readAgent(threadId);
    // The watch may have ended, or restarted, while the read was in flight.
    if (watches.get(threadId) !== watch) return;
    if (snapshot === null) {
      watches.delete(threadId);
      return;
    }
    const outcome = outcomeFromSnapshot(snapshot, watch.checks);
    if (outcome === null) {
      schedule(threadId, watch);
      return;
    }
    watches.delete(threadId);
    await deps.report({ commanderId: watch.commanderId, threadId, outcome });
  };

  const onStart = async (threadId: string) => {
    const existing = watches.get(threadId);
    if (existing) {
      existing.checks = 0;
      existing.blocked = false;
      schedule(threadId, existing);
      return;
    }
    const commanderId = await deps.ownerOf(threadId);
    if (commanderId === null) return;
    // Check again: the owner lookup is async, so another start may have arrived.
    if (watches.has(threadId)) return;
    const watch: Watch = { commanderId, checks: 0, timer: undefined, blocked: false };
    watches.set(threadId, watch);
    schedule(threadId, watch);
  };

  const onOutcome = async (threadId: string, outcome: AgentOutcome) => {
    const watch = watches.get(threadId);
    if (!watch) return;
    if (outcome.kind === "blocked") {
      // A blocked agent waits for the user, so it is not polled until it resumes.
      cancelTimer(watch);
      watch.blocked = true;
      await deps.report({ commanderId: watch.commanderId, threadId, outcome });
      return;
    }
    cancelTimer(watch);
    watches.delete(threadId);
    await deps.report({ commanderId: watch.commanderId, threadId, outcome });
  };

  return {
    handleOrchestrationEvent: async (event) => {
      const matched = watchSignalFromEvent(event);
      if (matched === null) return;
      if (matched.signal.kind === "start") {
        await onStart(matched.threadId);
      } else {
        await onOutcome(matched.threadId, matched.signal.outcome);
      }
    },
    isWatching: (threadId) => watches.has(threadId),
  };
}
