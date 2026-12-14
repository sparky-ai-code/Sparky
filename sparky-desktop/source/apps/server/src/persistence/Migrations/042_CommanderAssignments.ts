import * as Effect from "effect/Effect";
import * as SqlClient from "effect/unstable/sql/SqlClient";

// Keep all attempts. An old worker can never publish a result for a later
// attempt, and historical replays cannot allocate a new thread. No prompts,
// credentials, transcripts or tool output are kept in the assignment ledger.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    CREATE TABLE IF NOT EXISTS commander_assignments (
      environment_id TEXT NOT NULL,
      commander_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      assignment_id TEXT NOT NULL,
      attempt INTEGER NOT NULL CHECK (attempt >= 1),
      worker_id TEXT NOT NULL UNIQUE,
      intent_hash TEXT NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('reserved', 'running', 'finished', 'failed')),
      PRIMARY KEY (environment_id, commander_id, project_id, assignment_id, attempt)
    )
  `;
});
