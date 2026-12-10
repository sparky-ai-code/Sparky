// @effect-diagnostics globalDate:off globalDateInEffect:off
import { ThreadId } from "@sparky/contracts";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { initialThreadHeartbeatFireAt } from "../../../heartbeat/threadHeartbeatSchedule.ts";
import {
  clearThreadHeartbeat,
  getThreadHeartbeat,
  setThreadHeartbeat,
} from "../../../heartbeat/threadHeartbeatStore.ts";
import { ProjectionSnapshotQuery } from "../../../orchestration/Services/ProjectionSnapshotQuery.ts";
import { registerToolkitTool, type ToolkitInvocation } from "../toolkitRegistration.ts";
import { HeartbeatClearTool, HeartbeatListTool, HeartbeatSetTool } from "./tools.ts";

class HeartbeatThreadError extends Data.TaggedError("HeartbeatThreadError")<{
  readonly message: string;
}> {}

/** The note the model reads after a heartbeat is set, so it knows when it will wake. */
export function heartbeatSetNote(recurring: boolean): string {
  return recurring
    ? "The heartbeat repeats. Each beat is skipped while this thread is running. Call heartbeat_clear to stop it."
    : "The heartbeat fires once. A due beat waits while this thread is running and is retried after 60 seconds. It deactivates after it fires.";
}

export const registerHeartbeatTools = Effect.fn("McpHeartbeatTools.register")(function* () {
  const projection = yield* ProjectionSnapshotQuery;

  // A heartbeat is only for a live thread. The calling thread is always the target, so the
  // check reads the caller's own thread and never another's.
  const requireCallingThread = (scope: ToolkitInvocation) =>
    Effect.gen(function* () {
      const thread = Option.getOrNull(
        yield* projection.getThreadShellById(ThreadId.make(String(scope.threadId))),
      );
      if (!thread || thread.archivedAt !== null) {
        return yield* Effect.fail(
          new HeartbeatThreadError({ message: "The calling thread is no longer available." }),
        );
      }
      return String(scope.threadId);
    });

  const set = (payload: unknown, scope: ToolkitInvocation) =>
    Effect.gen(function* () {
      const input = yield* Schema.decodeUnknownEffect(HeartbeatSetTool.parametersSchema)(payload);
      const threadId = yield* requireCallingThread(scope);
      const nowIso = new Date().toISOString();
      const recurring = input.recurring ?? false;
      const nextFireAt = initialThreadHeartbeatFireAt(nowIso, input.delaySeconds);
      yield* setThreadHeartbeat({
        threadId,
        prompt: input.prompt.trim(),
        delaySeconds: input.delaySeconds,
        recurring,
        nextFireAt,
        nowIso,
      });
      const heartbeat = yield* getThreadHeartbeat(threadId);
      return {
        threadId,
        heartbeat,
        note: heartbeatSetNote(recurring),
      };
    });

  const clear = (payload: unknown, scope: ToolkitInvocation) =>
    Effect.gen(function* () {
      yield* Schema.decodeUnknownEffect(HeartbeatClearTool.parametersSchema)(payload);
      const threadId = yield* requireCallingThread(scope);
      const cleared = yield* clearThreadHeartbeat(threadId, new Date().toISOString());
      return {
        threadId,
        cleared,
        note: cleared ? "The heartbeat is cleared." : "No active heartbeat was set.",
      };
    });

  const list = (payload: unknown, scope: ToolkitInvocation) =>
    Effect.gen(function* () {
      yield* Schema.decodeUnknownEffect(HeartbeatListTool.parametersSchema)(payload);
      const threadId = yield* requireCallingThread(scope);
      return { threadId, heartbeat: yield* getThreadHeartbeat(threadId) };
    });

  yield* registerToolkitTool(HeartbeatSetTool, set);
  yield* registerToolkitTool(HeartbeatClearTool, clear);
  yield* registerToolkitTool(HeartbeatListTool, list);
});
