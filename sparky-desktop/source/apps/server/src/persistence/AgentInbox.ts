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

/**
 * Recipients each source thread has queued a message for since its last turn
 * started. The finished tag reads it so it does not repeat a report the agent
 * already sent. Process-local: it resets when the server restarts.
 */
const queuedRecipientsBySource = new Map<string, Set<string>>();

export const rememberQueuedMessage = (sourceThreadId: string, recipientThreadId: string): void => {
  const recipients = queuedRecipientsBySource.get(sourceThreadId) ?? new Set<string>();
  recipients.add(recipientThreadId);
  queuedRecipientsBySource.set(sourceThreadId, recipients);
};

/** True once when `sourceThreadId` queued a message for `recipientThreadId`; clears the record. */
export const takeQueuedMessage = (sourceThreadId: string, recipientThreadId: string): boolean => {
  const recipients = queuedRecipientsBySource.get(sourceThreadId);
  if (!recipients || !recipients.delete(recipientThreadId)) return false;
  if (recipients.size === 0) queuedRecipientsBySource.delete(sourceThreadId);
  return true;
};

/** Clears the queued-message record for a thread. Called when it starts a new turn. */
export const forgetQueuedMessages = (sourceThreadId: string): void => {
  queuedRecipientsBySource.delete(sourceThreadId);
};

export type AgentInboxEnqueueListener = (input: { readonly recipientThreadId: string }) => void;

const enqueueListeners = new Set<AgentInboxEnqueueListener>();

/**
 * Runs after every inbox insert, whichever writer made it. The Commander layer
 * uses this to wake an idle Commander when a message lands in its inbox.
 * Returns an unsubscribe function.
 */
export const onAgentInboxEnqueued = (listener: AgentInboxEnqueueListener): (() => void) => {
  enqueueListeners.add(listener);
  return () => {
    enqueueListeners.delete(listener);
  };
};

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
    rememberQueuedMessage(input.sourceThreadId, input.recipientThreadId);
    for (const listener of enqueueListeners) {
      try {
        listener({ recipientThreadId: input.recipientThreadId });
      } catch {
        // A listener failure must not fail the enqueue that already committed.
      }
    }
  }).pipe(Effect.orDie);

/**
 * Number of messages still queued for a recipient, that is, unread. Reading a message
 * with `drainAgentInbox` removes it, so a read message is never counted again.
 */
export const countAgentInboxMessages = (recipientThreadId: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const rows = yield* sql<{ readonly count: number }>`
      SELECT COUNT(*) AS count
      FROM thread_agent_inbox
      WHERE recipient_thread_id = ${recipientThreadId}
    `;
    return Number(rows[0]?.count ?? 0);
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
