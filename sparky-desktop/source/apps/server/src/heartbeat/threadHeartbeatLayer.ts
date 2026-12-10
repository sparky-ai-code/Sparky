// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalDateInEffect:off
import { CommandId, MessageId, ThreadId } from "@sparky/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import type * as Scope from "effect/Scope";
import * as SqlClient from "effect/unstable/sql/SqlClient";
import { randomUUID } from "node:crypto";

import { OrchestrationEngineService } from "../orchestration/Services/OrchestrationEngine.ts";
import { ProjectionSnapshotQuery } from "../orchestration/Services/ProjectionSnapshotQuery.ts";
import {
  threadHeartbeatLoop,
  toThreadHeartbeatPortError,
} from "./threadHeartbeatScheduler.ts";

/**
 * Starts the heartbeat tick loop. Startup calls `start` once the provider
 * reactors have subscribed, and the loop runs in that scope.
 */
export class ThreadHeartbeatScheduler extends Context.Service<
  ThreadHeartbeatScheduler,
  { readonly start: Effect.Effect<void, never, Scope.Scope> }
>()("t3/heartbeat/threadHeartbeatLayer/ThreadHeartbeatScheduler") {}

/**
 * Runs the heartbeat tick loop against the live read model and orchestration
 * engine. A heartbeat turn uses the thread's current runtime mode, interaction
 * mode, and model, so a beat never grants more access than the thread has.
 */
export const ThreadHeartbeatSchedulerLive = Layer.effect(
  ThreadHeartbeatScheduler,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const snapshots = yield* ProjectionSnapshotQuery;
    const engine = yield* OrchestrationEngineService;

    const loop = threadHeartbeatLoop({
      readThread: (threadId) =>
        snapshots.getThreadShellById(ThreadId.make(threadId)).pipe(
          Effect.mapError(toThreadHeartbeatPortError),
          Effect.map((shell) => {
            const thread = Option.getOrNull(shell);
            if (!thread || thread.archivedAt !== null) return null;
            return {
              running: thread.latestTurn?.state === "running",
              runtimeMode: thread.runtimeMode,
              interactionMode: thread.interactionMode,
              modelSelection: thread.modelSelection,
            };
          }),
        ),
      startTurn: ({ threadId, prompt, thread }) =>
        engine
          .dispatch({
            type: "thread.turn.start",
            commandId: CommandId.make(randomUUID()),
            threadId: ThreadId.make(threadId),
            message: {
              messageId: MessageId.make(randomUUID()),
              role: "user",
              text: prompt,
              attachments: [],
            },
            // No modelSelection: the turn uses the thread's model when it is accepted,
            // so a model change made after the lookup is not overridden.
            runtimeMode: thread.runtimeMode,
            interactionMode: thread.interactionMode,
            createdAt: new Date().toISOString(),
          })
          .pipe(Effect.mapError(toThreadHeartbeatPortError)),
    });

    return ThreadHeartbeatScheduler.of({
      start: loop.pipe(Effect.forkScoped, Effect.asVoid, Effect.provideService(SqlClient.SqlClient, sql)),
    });
  }),
);
