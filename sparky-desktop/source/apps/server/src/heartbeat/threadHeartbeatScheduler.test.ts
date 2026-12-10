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
const modelSelection = {
  instanceId: ProviderInstanceId.make("sparky"),
  model: "openai-codex/gpt-5.6",
};
const idle: HeartbeatThreadState = {
  running: false,
  runtimeMode: "full-access",
  interactionMode: "default",
  modelSelection,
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

const schedule = (threadId: string, delaySeconds: number, recurring: boolean) =>
  setThreadHeartbeat({
    threadId,
    prompt: `wake ${threadId}`,
    delaySeconds,
    recurring,
    nextFireAt: addSecondsIso(NOW, delaySeconds),
    nowIso: NOW,
  });

const layer = it.layer(Layer.mergeAll(NodeSqliteClient.layerMemory()));

layer("threadHeartbeatScheduler", (it) => {
  it.effect("fires a one-shot beat once on an idle thread, then deactivates it", () =>
    Effect.gen(function* () {
      yield* runMigrations();
      yield* schedule("t-oneshot", 60, false);
      const { ports, started } = makePorts({ "t-oneshot": idle });
      const dueAt = addSecondsIso(NOW, 60);

      assert.strictEqual((yield* runThreadHeartbeatTick(ports, dueAt)).fired, 1);
      assert.deepStrictEqual(started, [{ threadId: "t-oneshot", prompt: "wake t-oneshot" }]);
      assert.isNull(yield* getThreadHeartbeat("t-oneshot"));
      assert.strictEqual((yield* runThreadHeartbeatTick(ports, addSecondsIso(dueAt, 600))).fired, 0);
    }),
  );

  it.effect("skips a due beat on a running thread and keeps a recurring beat active", () =>
    Effect.gen(function* () {
      yield* runMigrations();
      yield* schedule("t-running", 60, true);
      const { ports, started } = makePorts({ "t-running": running });
      const dueAt = addSecondsIso(NOW, 60);

      assert.strictEqual((yield* runThreadHeartbeatTick(ports, dueAt)).skipped, 1);
      assert.deepStrictEqual(started, []);
      const heartbeat = yield* getThreadHeartbeat("t-running");
      assert.isTrue(heartbeat?.active ?? false);
      assert.strictEqual(heartbeat?.lastSkippedAt, dueAt);
      assert.strictEqual(heartbeat?.nextFireAt, addSecondsIso(dueAt, 60));
    }),
  );

  it.effect("holds a one-shot beat through a running thread and fires it once idle", () =>
    Effect.gen(function* () {
      yield* runMigrations();
      yield* schedule("t-busy", 60, false);
      const dueAt = addSecondsIso(NOW, 60);
      const busy = makePorts({ "t-busy": running });

      yield* runThreadHeartbeatTick(busy.ports, dueAt);
      assert.deepStrictEqual(busy.started, []);

      const idleNow = makePorts({ "t-busy": idle });
      assert.strictEqual((yield* runThreadHeartbeatTick(idleNow.ports, addSecondsIso(dueAt, 60))).fired, 1);
    }),
  );

  it.effect("deactivates a due beat whose thread no longer exists", () =>
    Effect.gen(function* () {
      yield* runMigrations();
      yield* schedule("t-gone", 60, true);
      const { ports, started } = makePorts({});

      assert.strictEqual((yield* runThreadHeartbeatTick(ports, addSecondsIso(NOW, 60))).stopped, 1);
      assert.deepStrictEqual(started, []);
      assert.isNull(yield* getThreadHeartbeat("t-gone"));
    }),
  );

  it.effect("times the next beat from the clock read after the thread lookup", () =>
    Effect.gen(function* () {
      yield* runMigrations();
      yield* schedule("t-clock", 60, true);
      const { ports } = makePorts({ "t-clock": idle });
      const dueAt = addSecondsIso(NOW, 60);
      // The lookup took an hour, so the turn is sent at sentAt, not at the listing time.
      const sentAt = addSecondsIso(NOW, 3600);

      assert.strictEqual((yield* runThreadHeartbeatTick(ports, dueAt, () => sentAt)).fired, 1);
      const heartbeat = yield* getThreadHeartbeat("t-clock");
      assert.strictEqual(heartbeat?.lastFiredAt, sentAt);
      assert.strictEqual(heartbeat?.nextFireAt, addSecondsIso(sentAt, 60));
    }),
  );

  it.effect("a stale tick cannot overwrite a heartbeat replaced after it was read", () =>
    Effect.gen(function* () {
      yield* runMigrations();
      yield* schedule("t-replaced", 60, false);
      const dueAt = addSecondsIso(NOW, 60);
      const due = (yield* listDueThreadHeartbeats(dueAt)).find((h) => h.threadId === "t-replaced");
      if (!due) throw new Error("expected the heartbeat to be due");

      // The agent replaces its heartbeat between the read and the write.
      yield* setThreadHeartbeat({
        threadId: "t-replaced",
        prompt: "new",
        delaySeconds: 3600,
        recurring: true,
        nextFireAt: addSecondsIso(dueAt, 3600),
        nowIso: dueAt,
      });
      const claimed = yield* recordThreadHeartbeatTick({
        threadId: "t-replaced",
        expectedNextFireAt: due.nextFireAt,
        active: false,
        nextFireAt: due.nextFireAt,
        firedAt: dueAt,
        skippedAt: null,
        nowIso: dueAt,
      });
      assert.isFalse(claimed);
      assert.strictEqual((yield* getThreadHeartbeat("t-replaced"))?.delaySeconds, 3600);
    }),
  );
});

it.effect("keeps a heartbeat across a server restart and fires it after the restart", () =>
  Effect.gen(function* () {
    const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "thread-heartbeat-"));
    const filename = NodePath.join(dir, "state.sqlite");
    try {
      // First process: the agent schedules its wake-up, then the server stops.
      yield* Effect.gen(function* () {
        yield* runMigrations();
        yield* schedule("t-restart", 120, false);
      }).pipe(Effect.provide(NodeSqliteClient.layer({ filename })), Effect.scoped);

      // Second process: a fresh connection, with no in-memory state carried over.
      const { ports, started } = makePorts({ "t-restart": idle });
      const summary = yield* Effect.gen(function* () {
        yield* runMigrations();
        return yield* runThreadHeartbeatTick(ports, addSecondsIso(NOW, 120));
      }).pipe(Effect.provide(NodeSqliteClient.layer({ filename })), Effect.scoped);

      assert.strictEqual(summary.fired, 1);
      assert.deepStrictEqual(started, [{ threadId: "t-restart", prompt: "wake t-restart" }]);
    } finally {
      NodeFS.rmSync(dir, { recursive: true, force: true });
    }
  }),
);
