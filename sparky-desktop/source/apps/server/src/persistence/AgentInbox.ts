// @effect-diagnostics nodeBuiltinImport:off
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/unstable/sql/SqlClient";

/**
 * Hidden per-thread inbox for agent-to-agent messages.
 *
 * Agent messages are queued here instead of being dispatched as user turns, so
 * they never appear in the recipient's chat as if the user had sent them. The
 * recipient drains its inbox through sparky_inbox_check, which returns the
 * messages to the model only.
 */
export const AgentInboxMessage = Schema.Struct({
  inboxId: Schema.String,
  sourceThreadId: Schema.String,
  sourceEnvironmentId: Schema.String,
  message: Schema.String,
  createdAt: Schema.String,
});
export type AgentInboxMessage = typeof AgentInboxMessage.Type;

export const enqueueAgentInboxMessage = (
  input: AgentInboxMessage & { readonly recipientThreadId: string },
) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`
      INSERT INTO thread_agent_inbox (
        inbox_id,
        recipient_thread_id,
        source_thread_id,
        source_environment_id,
        message,
        created_at
      )
      VALUES (
        ${input.inboxId},
        ${input.recipientThreadId},
        ${input.sourceThreadId},
        ${input.sourceEnvironmentId},
        ${input.message},
        ${input.createdAt}
      )
    `;
  }).pipe(Effect.orDie);

/**
 * Atomically removes and returns every queued message for a recipient. A single
 * DELETE ... RETURNING statement means a message enqueued concurrently is either
 * drained now or kept for the next check; it is never dropped.
 */
export const drainAgentInbox = (recipientThreadId: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const rows = yield* sql<{
      readonly inbox_id: string;
      readonly source_thread_id: string;
      readonly source_environment_id: string;
      readonly message: string;
      readonly created_at: string;
    }>`
      DELETE FROM thread_agent_inbox
      WHERE recipient_thread_id = ${recipientThreadId}
      RETURNING inbox_id, source_thread_id, source_environment_id, message, created_at
    `;
    return rows
      .map((row) => ({
        inboxId: row.inbox_id,
        sourceThreadId: row.source_thread_id,
        sourceEnvironmentId: row.source_environment_id,
        message: row.message,
        createdAt: row.created_at,
      }))
      .sort((left, right) =>
        left.createdAt === right.createdAt
          ? left.inboxId.localeCompare(right.inboxId)
          : left.createdAt.localeCompare(right.createdAt),
      );
  }).pipe(Effect.orDie);
