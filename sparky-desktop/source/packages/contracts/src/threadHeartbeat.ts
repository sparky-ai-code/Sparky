import * as Schema from "effect/Schema";

import { IsoDateTime, ThreadId } from "./baseSchemas.ts";

/** Bounds for a heartbeat delay or interval, in seconds. */
export const THREAD_HEARTBEAT_MIN_DELAY_SECONDS = 60;
export const THREAD_HEARTBEAT_MAX_DELAY_SECONDS = 3600;

/** One thread's scheduled wake-up. A thread has at most one heartbeat row. */
export const ThreadHeartbeat = Schema.Struct({
  threadId: ThreadId,
  prompt: Schema.String,
  delaySeconds: Schema.Int,
  recurring: Schema.Boolean,
  active: Schema.Boolean,
  nextFireAt: IsoDateTime,
  lastFiredAt: Schema.NullOr(IsoDateTime),
  lastSkippedAt: Schema.NullOr(IsoDateTime),
});
export type ThreadHeartbeat = typeof ThreadHeartbeat.Type;

export class ThreadHeartbeatError extends Schema.TaggedErrorClass<ThreadHeartbeatError>()(
  "ThreadHeartbeatError",
  {
    operation: Schema.String,
    reason: Schema.Literals(["invalid-input", "not-found", "storage"]),
    message: Schema.String,
  },
) {}

export const ThreadHeartbeatListInput = Schema.Struct({ threadId: ThreadId });
export type ThreadHeartbeatListInput = typeof ThreadHeartbeatListInput.Type;

export const ThreadHeartbeatListResult = Schema.Struct({
  heartbeat: Schema.NullOr(ThreadHeartbeat),
});
export type ThreadHeartbeatListResult = typeof ThreadHeartbeatListResult.Type;

export const ThreadHeartbeatClearInput = Schema.Struct({ threadId: ThreadId });
export type ThreadHeartbeatClearInput = typeof ThreadHeartbeatClearInput.Type;

export const ThreadHeartbeatClearResult = Schema.Struct({ cleared: Schema.Boolean });
export type ThreadHeartbeatClearResult = typeof ThreadHeartbeatClearResult.Type;
