import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/unstable/sql/SqlClient";

import { runMigrations } from "../Migrations.ts";
import * as NodeSqliteClient from "../NodeSqliteClient.ts";

const layer = it.layer(Layer.mergeAll(NodeSqliteClient.layerMemory()));

layer("040_ThreadHeartbeats", (it) => {
  it.effect("creates thread_heartbeats with one row per thread and a due-scan index", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;

      yield* runMigrations();

      const columns = yield* sql<{ readonly name: string }>`
        PRAGMA table_info(thread_heartbeats)
      `;
      assert.deepStrictEqual(
        columns.map((column) => column.name),
        [
          "thread_id",
          "prompt",
          "delay_seconds",
          "recurring",
          "active",
          "next_fire_at",
          "created_at",
          "updated_at",
          "last_fired_at",
          "last_skipped_at",
        ],
      );

      const indexes = yield* sql<{ readonly name: string }>`
        PRAGMA index_list(thread_heartbeats)
      `;
      assert.isTrue(indexes.some((index) => index.name === "idx_thread_heartbeats_due"));

      const migrations = yield* sql<{ readonly migration_id: number; readonly name: string }>`
        SELECT migration_id, name
        FROM effect_sql_migrations
        WHERE migration_id = 40
      `;
      assert.deepStrictEqual(migrations, [{ migration_id: 40, name: "ThreadHeartbeats" }]);
    }),
  );
});
