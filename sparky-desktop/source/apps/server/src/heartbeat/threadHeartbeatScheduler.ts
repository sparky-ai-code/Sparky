// @effect-diagnostics globalDate:off globalDateInEffect:off
import type { OrchestrationThreadShell } from "@sparky/contracts";
import * as Cause from "effect/Cause";
import * as Data from "effect/Data";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Schedule from "effect/Schedule";

import {
  THREAD_HEARTBEAT_TICK_MS,
  decideThreadHeartbeatTick,
} from "./threadHeartbeatSchedule.ts";
import {
  listDueThreadHeartbeats,
  recordThreadHeartbeatTick,
} from "./threadHeartbeatStore.ts";

/** What the scheduler needs to know about a thread before it wakes it. */
export type HeartbeatThreadState = Pick<
  OrchestrationThreadShell,
  "runtimeMode" | "interactionMode" | "modelSelection"
> & { readonly running: boolean };

/** A port call failed. The message is the underlying error's message. */
export class ThreadHeartbeatPortError extends Data.TaggedError("ThreadHeartbeatPortError")<{
  readonly message: string;
}> {}

export const toThreadHeartbeatPortError = (cause: unknown): ThreadHeartbeatPortError =>
  new ThreadHeartbeatPortError({
    message: cause instanceof Error ? cause.message : String(cause),
  });

/** Ports keep the scheduler free of the orchestration engine, so tests can fake it. */
export interface ThreadHeartbeatPorts {
  /** Null when the thread does not exist or is archived. */
  readonly readThread: (
    threadId: string,
  ) => Effect.Effect<HeartbeatThreadState | null, ThreadHeartbeatPortError>;
  /** Sends the prompt as a new user turn on an idle thread. */
  readonly startTurn: (input: {
    readonly threadId: string;
    readonly prompt: string;
    readonly thread: HeartbeatThreadState;
  }) => Effect.Effect<unknown, ThreadHeartbeatPortError>;
}

export interface ThreadHeartbeatTickSummary {
  readonly fired: number;
  readonly skipped: number;
  readonly stopped: number;
  /** Heartbeats changed or cleared while this tick ran. They are left alone. */
  readonly conflicts: number;
}

/**
 * One pass over every due heartbeat. The database write comes before the turn is
 * sent, and it is conditional, so each beat fires at most once even if the server
 * crashes mid-tick. A failure on one thread is logged and the others still run.
 */
export const runThreadHeartbeatTick = (ports: ThreadHeartbeatPorts, nowIso: string) =>
  Effect.gen(function* () {
    const due = yield* listDueThreadHeartbeats(nowIso);
    const summary = { fired: 0, skipped: 0, stopped: 0, conflicts: 0 };

    for (const heartbeat of due) {
      yield* Effect.gen(function* () {
        const thread = yield* ports.readThread(heartbeat.threadId);
        const decision = decideThreadHeartbeatTick({
          schedule: {
            delaySeconds: heartbeat.delaySeconds,
            recurring: heartbeat.recurring,
            nextFireAt: heartbeat.nextFireAt,
          },
          nowIso,
          thread: thread ? { running: thread.running } : null,
        });
        if (decision.kind === "wait") return;

        const claim = {
          threadId: heartbeat.threadId,
          expectedNextFireAt: heartbeat.nextFireAt,
          nowIso,
        };

        if (decision.kind === "stop") {
          const claimed = yield* recordThreadHeartbeatTick({
            ...claim,
            active: false,
            nextFireAt: heartbeat.nextFireAt,
            firedAt: null,
            skippedAt: null,
          });
          if (claimed) summary.stopped += 1;
          else summary.conflicts += 1;
          return;
        }

        if (decision.kind === "skip") {
          const claimed = yield* recordThreadHeartbeatTick({
            ...claim,
            active: true,
            nextFireAt: decision.nextFireAt,
            firedAt: null,
            skippedAt: nowIso,
          });
          if (claimed) summary.skipped += 1;
          else summary.conflicts += 1;
          return;
        }

        const claimed = yield* recordThreadHeartbeatTick({
          ...claim,
          active: decision.active,
          nextFireAt: decision.nextFireAt,
          firedAt: nowIso,
          skippedAt: null,
        });
        if (!claimed || !thread) {
          summary.conflicts += 1;
          return;
        }
        yield* ports.startTurn({ threadId: heartbeat.threadId, prompt: heartbeat.prompt, thread });
        summary.fired += 1;
      }).pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("thread heartbeat failed", {
            threadId: heartbeat.threadId,
            cause: Cause.pretty(cause),
          }),
        ),
      );
    }
    return summary;
  });

/**
 * Forks the tick loop into the caller's scope. The clock is read inside the loop
 * so each tick sees the current time. A failed tick is logged and the loop continues.
 */
export const startThreadHeartbeatScheduler = (
  ports: ThreadHeartbeatPorts,
  now: () => string = () => new Date().toISOString(),
) =>
  Effect.forkScoped(
    Effect.flatMap(Effect.sync(now), (nowIso) => runThreadHeartbeatTick(ports, nowIso)).pipe(
      Effect.catchCause((cause) =>
        Effect.logWarning("thread heartbeat tick failed", { cause: Cause.pretty(cause) }),
      ),
      Effect.repeat(Schedule.spaced(Duration.millis(THREAD_HEARTBEAT_TICK_MS))),
      Effect.asVoid,
    ),
  );
