import * as Effect from "effect/Effect";
import * as SqlClient from "effect/unstable/sql/SqlClient";

// One wake-up schedule per thread. The scheduler reads due rows from the
// database on every tick, so a server restart loses no heartbeat.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE TABLE IF NOT EXISTS thread_heartbeats (
      thread_id TEXT PRIMARY KEY,
      prompt TEXT NOT NULL,
      delay_seconds INTEGER NOT NULL,
      recurring INTEGER NOT NULL,
      active INTEGER NOT NULL,
      next_fire_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_fired_at TEXT,
      last_skipped_at TEXT
    )
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_thread_heartbeats_due
    ON thread_heartbeats(active, next_fire_at)
  `;
});
