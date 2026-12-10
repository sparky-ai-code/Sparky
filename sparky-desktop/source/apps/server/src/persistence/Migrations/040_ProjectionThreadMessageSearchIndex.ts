import * as Effect from "effect/Effect";
import * as SqlClient from "effect/unstable/sql/SqlClient";

// Message search pages newest-first across all threads. The existing
// (thread_id, created_at, message_id) index cannot serve a global ordering, so
// this index lets each page seek into created_at/message_id instead of scanning
// and sorting the whole table.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_projection_thread_messages_created_message
    ON projection_thread_messages(created_at, message_id)
  `;
});
