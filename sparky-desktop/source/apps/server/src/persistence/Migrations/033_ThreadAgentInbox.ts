import * as Effect from "effect/Effect";
import * as SqlClient from "effect/unstable/sql/SqlClient";

// Hidden per-thread inbox for agent-to-agent messages. Rows are never rendered
// into the recipient's chat; the recipient drains them with sparky_inbox_check.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE TABLE IF NOT EXISTS thread_agent_inbox (
      inbox_id TEXT PRIMARY KEY,
      recipient_thread_id TEXT NOT NULL,
      source_thread_id TEXT NOT NULL,
      source_environment_id TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_thread_agent_inbox_recipient_created
    ON thread_agent_inbox(recipient_thread_id, created_at, inbox_id)
  `;
});
