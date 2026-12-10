// @effect-diagnostics globalDate:off
import {
  THREAD_HEARTBEAT_MAX_DELAY_SECONDS,
  THREAD_HEARTBEAT_MIN_DELAY_SECONDS,
} from "@sparky/contracts";

/** How often the server checks for due heartbeats. A beat is at most this late. */
export const THREAD_HEARTBEAT_TICK_MS = 10_000;

/** A one-shot beat that lands on a running thread is retried after this long. */
export const THREAD_HEARTBEAT_RETRY_SECONDS = THREAD_HEARTBEAT_MIN_DELAY_SECONDS;

export interface ThreadHeartbeatSchedule {
  readonly delaySeconds: number;
  readonly recurring: boolean;
  readonly nextFireAt: string;
}

/** What one due heartbeat should do on this tick. */
export type ThreadHeartbeatDecision =
  /** Not due yet. */
  | { readonly kind: "wait" }
  /** The thread is gone or archived. Deactivate the heartbeat. */
  | { readonly kind: "stop" }
  /** The thread is running. Send nothing; check again at `nextFireAt`. */
  | { readonly kind: "skip"; readonly nextFireAt: string }
  /** The thread is idle. Send the prompt; `active` is false for a one-shot beat. */
  | { readonly kind: "fire"; readonly active: boolean; readonly nextFireAt: string };

export const isValidThreadHeartbeatDelay = (seconds: number): boolean =>
  Number.isInteger(seconds) &&
  seconds >= THREAD_HEARTBEAT_MIN_DELAY_SECONDS &&
  seconds <= THREAD_HEARTBEAT_MAX_DELAY_SECONDS;

/** The current time as an ISO-8601 string. Callers read the clock through this. */
export const heartbeatNowIso = (): string => new Date().toISOString();

/** Adds whole seconds to an ISO-8601 timestamp and returns the ISO-8601 result. */
export const addSecondsIso = (iso: string, seconds: number): string =>
  new Date(Date.parse(iso) + seconds * 1000).toISOString();

/** The first fire time for a heartbeat created at `nowIso`. */
export const initialThreadHeartbeatFireAt = (nowIso: string, delaySeconds: number): string =>
  addSecondsIso(nowIso, delaySeconds);

/**
 * Decides one due heartbeat's action. A recurring beat measures its next
 * interval from now, not from its old due time, so a server that was down for
 * hours fires once on return instead of replaying every missed beat.
 */
export function decideThreadHeartbeatTick(input: {
  readonly schedule: ThreadHeartbeatSchedule;
  readonly nowIso: string;
  /** Null when the thread no longer exists or is archived. */
  readonly thread: { readonly running: boolean } | null;
}): ThreadHeartbeatDecision {
  const { schedule, nowIso, thread } = input;
  if (Date.parse(schedule.nextFireAt) > Date.parse(nowIso)) return { kind: "wait" };
  if (thread === null) return { kind: "stop" };
  if (thread.running) {
    const retrySeconds = schedule.recurring ? schedule.delaySeconds : THREAD_HEARTBEAT_RETRY_SECONDS;
    return { kind: "skip", nextFireAt: addSecondsIso(nowIso, retrySeconds) };
  }
  if (schedule.recurring) {
    return {
      kind: "fire",
      active: true,
      nextFireAt: addSecondsIso(nowIso, schedule.delaySeconds),
    };
  }
  return { kind: "fire", active: false, nextFireAt: schedule.nextFireAt };
}
