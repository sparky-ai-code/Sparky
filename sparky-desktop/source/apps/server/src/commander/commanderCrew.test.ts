// @effect-diagnostics nodeBuiltinImport:off
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { assert, it } from "@effect/vitest";
import type { CommanderActivityListResult } from "@sparky/contracts";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/unstable/sql/SqlClient";

import { runMigrations } from "../persistence/Migrations.ts";
import * as NodeSqliteClient from "../persistence/NodeSqliteClient.ts";
import { readCommanderActivity } from "./commanderCrew.ts";
import { createCommanderStore } from "./commanderStore.ts";
import { createTriggerStore } from "./triggerStore.ts";

const layer = it.layer(NodeSqliteClient.layerMemory());
layer("Commander roster", (it) => {
  it.effect("returns only live owned or visibly watched threads, not private activity", () =>
    Effect.gen(function* () {
      yield* runMigrations();
      const dir = yield* Effect.acquireRelease(
        Effect.promise(() => NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "sparky-roster-"))),
        (path) => Effect.promise(() => NodeFSP.rm(path, { recursive: true, force: true })),
      );
      const rootDir = NodePath.join(dir, "commanders");
      const store = createCommanderStore({ rootDir });
      const triggers = createTriggerStore({ rootDir });
      const threadId = "captain";
      const read = () => readCommanderActivity(store, dir, { threadId, includeCrew: true });
      yield* Effect.promise(async () => {
        await store.promote({ threadId, actor: "user" });
        for (const id of ["active", "error", "archived", "deleted", "foreign"]) {
          await triggers.registerBackgroundThread(id, threadId);
        }
        await triggers.registerBackgroundThread("other", "another");
        for (const id of ["visible", "other", "active", "visible", threadId]) {
          await triggers.create({
            commanderId: threadId,
            threadId: id,
            goal: "Check",
            name: "Status",
          });
        }
      });
      const sql = yield* SqlClient.SqlClient;
      for (const id of [
        threadId,
        "visible",
        "active",
        "error",
        "archived",
        "deleted",
        "foreign",
        "other",
      ]) {
        yield* sql`
          INSERT INTO projection_threads
            (thread_id, title, project_id, created_at, updated_at, hidden, archived_at, deleted_at,
             pending_approval_count, model_selection_json)
          VALUES (${id}, ${id}, ${id === "foreign" ? "elsewhere" : "project"}, 'x', 'y',
            ${id === "visible" || id === threadId ? 0 : 1}, ${id === "archived" ? "z" : null},
            ${id === "deleted" ? "z" : null}, ${id === "visible" ? 1 : 0},
            ${id === "error" ? "malformed model fixture" : '{"model":"local"}'})`;
        yield* sql`INSERT INTO projection_thread_sessions
          (thread_id, status, active_turn_id, last_error, updated_at)
          VALUES (${id}, ${id === "error" ? "error" : "running"}, 'turn', 'private detail', 'y')`;
      }
      const legacy = yield* readCommanderActivity(store, dir, { threadId });
      assert.deepStrictEqual(legacy, { entries: [] });
      const recorded = yield* Effect.promise(() =>
        store.appendActivity(threadId, {
          kind: "action",
          request: "Export ready",
          silentRetries: 0,
          escalated: true,
          inboxMessageId: "status",
          inboxStatus: "failed",
          note: "private inbox error",
        }),
      );
      const result: CommanderActivityListResult = yield* read();
      assert.deepStrictEqual(result.entries, [
        { ...recorded, note: "The Commander could not process this message." },
      ]);
      assert.deepStrictEqual(result.crew, [
        {
          threadId: "active",
          title: "active",
          kind: "background",
          status: "running",
          model: "local",
          updatedAt: "y",
        },
        {
          threadId: "error",
          title: "error",
          kind: "background",
          status: "failed",
          model: "",
          updatedAt: "y",
        },
        {
          threadId: "visible",
          title: "visible",
          kind: "watched",
          status: "approval",
          model: "local",
          updatedAt: "y",
        },
      ]);
      yield* sql`UPDATE projection_threads SET pending_user_input_count = 1 WHERE thread_id = 'active'`;
      assert.equal((yield* read()).crew?.[0]?.status, "input");
      yield* Effect.promise(() => store.uncommand(threadId));
      assert.deepStrictEqual((yield* read()).crew, []);
    }),
  );
});
