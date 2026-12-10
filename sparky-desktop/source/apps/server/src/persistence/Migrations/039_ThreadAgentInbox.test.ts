import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/unstable/sql/SqlClient";

import { runMigrations } from "../Migrations.ts";
import * as NodeSqliteClient from "../NodeSqliteClient.ts";

const layer = it.layer(Layer.mergeAll(NodeSqliteClient.layerMemory()));

layer("039_ThreadAgentInbox", (it) => {
  // Databases already migrated past id 33 by another build never ran the old
  // 033 inbox migration, so thread_agent_inbox was missing and every agent
  // message or inbox check failed with "Failed to prepare statement".
  it.effect("creates thread_agent_inbox on databases already migrated to 38", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;

      yield* runMigrations({ toMigrationInclusive: 38 });

      const beforeFix = yield* sql<{ readonly name: string }>`
        PRAGMA table_info(thread_agent_inbox)
      `;
      assert.strictEqual(beforeFix.length, 0);

      yield* runMigrations();

      const columns = yield* sql<{ readonly name: string }>`
        PRAGMA table_info(thread_agent_inbox)
      `;
      assert.deepStrictEqual(
        columns.map((column) => column.name),
        [
          "inbox_id",
          "recipient_thread_id",
          "source_thread_id",
          "source_environment_id",
          "message",
          "created_at",
        ],
      );

      const migrations = yield* sql<{
        readonly migration_id: number;
        readonly name: string;
      }>`
        SELECT migration_id, name
        FROM effect_sql_migrations
        WHERE migration_id = 39
      `;
      assert.deepStrictEqual(migrations, [{ migration_id: 39, name: "ThreadAgentInbox" }]);
    }),
  );
});
