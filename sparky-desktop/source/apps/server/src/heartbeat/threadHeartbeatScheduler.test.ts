// @effect-diagnostics nodeBuiltinImport:off
import { assert, it } from "@effect/vitest";
import { ProviderInstanceId } from "@sparky/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { runMigrations } from "../persistence/Migrations.ts";
import * as NodeSqliteClient from "../persistence/NodeSqliteClient.ts";
import { addSecondsIso } from "./threadHeartbeatSchedule.ts";
import {
  runThreadHeartbeatTick,
  type HeartbeatThreadState,
  type ThreadHeartbeatPorts,
} from "./threadHeartbeatScheduler.ts";
import {
  getThreadHeartbeat,
  listDueThreadHeartbeats,
  recordThreadHeartbeatTick,
  setThreadHeartbeat,
} from "./threadHeartbeatStore.ts";

const NOW = "2026-12-10T12:00:00.000Z";

const idle: HeartbeatThreadState = {
  running: false,
  runtimeMode: "full-access",
  interactionMode: "default",
  modelSelection: {
    instanceId: ProviderInstanceId.make("sparky"),
    model: "openai-codex/gpt-5.6",
  },
};
const running: HeartbeatThreadState = { ...idle, running: true };

/** Fake thread lookup and turn sink. A missing key means the thread is gone. */
const makePorts = (threads: Record<string, HeartbeatThreadState>) => {
  const started: Array<{ readonly threadId: string; readonly prompt: string }> = [];
  const ports: ThreadHeartbeatPorts = {
    readThread: (threadId) => Effect.sync(() => threads[threadId] ?? null),
    startTurn: ({ threadId, prompt }) =>
      Effect.sync(() => {
        started.push({ threadId, prompt });
      }),
  };
  return { ports, started };
};

const schedule = (threadId: string, delaySeconds: number, recurring: boolean, nowIso = NOW) =>
  setThreadHeartbeat({
    threadId,
    prompt: `wake ${threadId}`,
    delaySeconds,
    recurring,
    nextFireAt: addSecondsIso(nowIso, delaySeconds),
    nowIso,
  });

const layer = it.layer(Layer.mergeAll(NodeSqliteClient.layerMemory()));

layer("threadHeartbeatScheduler", (it) => {
  it.effect("fires a one-shot beat on an idle thread once, then deactivates it", () =>
    Effect.gen(function* () {
      yield* runMigrations();
      const threadId = "thread-oneshot";
      yield* schedule(threadId, 60, false);
      const { ports, started } = makePorts({ [threadId]: idle });
      const dueAt = addSecondsIso(NOW, 60);

      const first = yield* runThreadHeartbeatTick(ports, dueAt);
      assert.strictEqual(first.fired, 1);
      assert.deepStrictEqual(started, [{ threadId, prompt: `wake ${threadId}` }]);
      assert.isNull(yield* getThreadHeartbeat(threadId));

      const second = yield* runThreadHeartbeatTick(ports, addSecondsIso(dueAt, 600));
      assert.strictEqual(second.fired, 0);
      assert.strictEqual(started.length, 1);
    }),
  );

  it.effect("skips a due beat on a running thread and keeps a recurring beat active", () =>
    Effect.gen(function* () {
      yield* runMigrations();
      const threadId = "thread-running";
      yield* schedule(threadId, 60, true);
      const { ports, started } = makePorts({ [threadId]: running });
      const dueAt = addSecondsIso(NOW, 60);

      const summary = yield* runThreadHeartbeatTick(ports, dueAt);
      assert.strictEqual(summary.skipped, 1);
      assert.strictEqual(summary.fired, 0);
      assert.deepStrictEqual(started, []);

      const heartbeat = yield* getThreadHeartbeat(threadId);
      assert.isNotNull(heartbeat);
      assert.isTrue(heartbeat?.active ?? false);
      assert.strictEqual(heartbeat?.lastSkippedAt, dueAt);
      // A recurring beat that was skipped waits one full interval before trying again.
      assert.strictEqual(heartbeat?.nextFireAt, addSecondsIso(dueAt, 60));
    }),
  );

  it.effect("holds a one-shot beat through a running thread and fires it once the thread is idle", () =>
    Effect.gen(function* () {
      yield* runMigrations();
      const threadId = "thread-oneshot-busy";
      yield* schedule(threadId, 60, false);
      const dueAt = addSecondsIso(NOW, 60);
      const busy = makePorts({ [threadId]: running });

      yield* runThreadHeartbeatTick(busy.ports, dueAt);
      assert.deepStrictEqual(busy.started, []);
      assert.isNotNull(yield* getThreadHeartbeat(threadId));

      const retryAt = addSecondsIso(dueAt, 60);
      const idleNow = makePorts({ [threadId]: idle });
      const summary = yield* runThreadHeartbeatTick(idleNow.ports, retryAt);
      assert.strictEqual(summary.fired, 1);
      assert.strictEqual(idleNow.started.length, 1);
    }),
  );

  it.effect("deactivates a due beat whose thread no longer exists", () =>
    Effect.gen(function* () {
      yield* runMigrations();
      const threadId = "thread-gone";
      yield* schedule(threadId, 60, true);
      const { ports, started } = makePorts({});

      const summary = yield* runThreadHeartbeatTick(ports, addSecondsIso(NOW, 60));
      assert.strictEqual(summary.stopped, 1);
      assert.deepStrictEqual(started, []);
      assert.isNull(yield* getThreadHeartbeat(threadId));
    }),
  );

  it.effect("a stale tick cannot overwrite a heartbeat that was replaced after it was read", () =>
    Effect.gen(function* () {
      yield* runMigrations();
      const threadId = "thread-replaced";
      yield* schedule(threadId, 60, false);
      const due = (yield* listDueThreadHeartbeats(addSecondsIso(NOW, 60))).find(
        (heartbeat) => heartbeat.threadId === threadId,
      );
      if (!due) throw new Error("expected the heartbeat to be due");

      // The agent replaces its heartbeat while the tick is between read and write.
      yield* schedule(threadId, 3600, true, addSecondsIso(NOW, 60));

      const claimed = yield* recordThreadHeartbeatTick({
        threadId,
        expectedNextFireAt: due.nextFireAt,
        active: false,
        nextFireAt: due.nextFireAt,
        firedAt: addSecondsIso(NOW, 60),
        skippedAt: null,
        nowIso: addSecondsIso(NOW, 60),
      });
      assert.isFalse(claimed);
      const current = yield* getThreadHeartbeat(threadId);
      assert.isTrue(current?.active ?? false);
      assert.strictEqual(current?.delaySeconds, 3600);
    }),
  );

});

it.effect("keeps a heartbeat across a server restart and fires it after the restart", () =>
  Effect.gen(function* () {
    const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "thread-heartbeat-"));
    const filename = NodePath.join(dir, "state.sqlite");
    try {
      const threadId = "thread-restart";
      // First process: the agent schedules its wake-up, then the server stops.
      yield* Effect.gen(function* () {
        yield* runMigrations();
        yield* schedule(threadId, 120, false);
      }).pipe(Effect.provide(NodeSqliteClient.layer({ filename })), Effect.scoped);

      // Second process: a fresh database connection, no in-memory state carried over.
      const { ports, started } = makePorts({ [threadId]: idle });
      const summary = yield* Effect.gen(function* () {
        yield* runMigrations();
        return yield* runThreadHeartbeatTick(ports, addSecondsIso(NOW, 120));
      }).pipe(Effect.provide(NodeSqliteClient.layer({ filename })), Effect.scoped);

      assert.strictEqual(summary.fired, 1);
      assert.deepStrictEqual(started, [{ threadId, prompt: `wake ${threadId}` }]);
    } finally {
      NodeFS.rmSync(dir, { recursive: true, force: true });
    }
  }),
);
