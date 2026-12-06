import * as Effect from "effect/Effect";
import * as SqlClient from "effect/unstable/sql/SqlClient";

/**
 * Adds the thread-level `hidden` flag used by Commander background threads.
 * Hidden threads are left out of thread lists (sidebar, shell, project lists)
 * and can still be read by id. Existing rows stay visible (default 0).
 */
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const threadColumns = yield* sql<{ readonly name: string }>`
    PRAGMA table_info(projection_threads)
  `;
  if (!threadColumns.some((column) => column.name === "hidden")) {
    yield* sql`
      ALTER TABLE projection_threads
      ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0
    `;
  }
});
