import * as Effect from "effect/Effect";
import * as SqlClient from "effect/unstable/sql/SqlClient";

/**
 * Adds the per-message `hidden` flag used by Commander-internal turns
 * (inbox messages and silent retries). Existing rows stay visible (default 0).
 */
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const messageColumns = yield* sql<{ readonly name: string }>`
    PRAGMA table_info(projection_thread_messages)
  `;
  if (!messageColumns.some((column) => column.name === "hidden")) {
    yield* sql`
      ALTER TABLE projection_thread_messages
      ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0
    `;
  }
});
