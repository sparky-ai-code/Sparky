import { ThreadId, type ThreadHeartbeat } from "@sparky/contracts";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/unstable/sql/SqlClient";

/** Due heartbeats fetched per tick. A backlog drains over several ticks. */
const DUE_BATCH_LIMIT = 100;

interface ThreadHeartbeatRow {
  readonly thread_id: string;
  readonly prompt: string;
  readonly delay_seconds: number;
  readonly recurring: number;
  readonly active: number;
  readonly next_fire_at: string;
  readonly last_fired_at: string | null;
  readonly last_skipped_at: string | null;
}

const toHeartbeat = (row: ThreadHeartbeatRow): ThreadHeartbeat => ({
  threadId: ThreadId.make(row.thread_id),
  prompt: row.prompt,
  delaySeconds: row.delay_seconds,
  recurring: row.recurring === 1,
  active: row.active === 1,
  nextFireAt: row.next_fire_at,
  lastFiredAt: row.last_fired_at,
  lastSkippedAt: row.last_skipped_at,
});

/**
 * Creates or replaces the thread's heartbeat and marks it active. A thread has
 * one heartbeat, so a second set overwrites the first.
 */
export const setThreadHeartbeat = (input: {
  readonly threadId: string;
  readonly prompt: string;
  readonly delaySeconds: number;
  readonly recurring: boolean;
  readonly nextFireAt: string;
  readonly nowIso: string;
}) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`
      INSERT INTO thread_heartbeats (
        thread_id, prompt, delay_seconds, recurring, active,
        next_fire_at, created_at, updated_at, last_fired_at, last_skipped_at
      )
      VALUES (
        ${input.threadId}, ${input.prompt}, ${input.delaySeconds}, ${input.recurring ? 1 : 0}, 1,
        ${input.nextFireAt}, ${input.nowIso}, ${input.nowIso}, NULL, NULL
      )
      ON CONFLICT(thread_id) DO UPDATE SET
        prompt = excluded.prompt,
        delay_seconds = excluded.delay_seconds,
        recurring = excluded.recurring,
        active = 1,
        next_fire_at = excluded.next_fire_at,
        updated_at = excluded.updated_at,
        last_fired_at = NULL,
        last_skipped_at = NULL
    `;
  });

/** Deactivates the thread's heartbeat. Returns false when none was active. */
export const clearThreadHeartbeat = (threadId: string, nowIso: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const rows = yield* sql<{ readonly thread_id: string }>`
      UPDATE thread_heartbeats
      SET active = 0, updated_at = ${nowIso}
      WHERE thread_id = ${threadId} AND active = 1
      RETURNING thread_id
    `;
    return rows.length > 0;
  });

export const getThreadHeartbeat = (threadId: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const rows = yield* sql<ThreadHeartbeatRow>`
      SELECT thread_id, prompt, delay_seconds, recurring, active, next_fire_at, last_fired_at, last_skipped_at
      FROM thread_heartbeats
      WHERE thread_id = ${threadId} AND active = 1
    `;
    return rows[0] ? toHeartbeat(rows[0]) : null;
  });

/** Active heartbeats whose fire time has arrived, oldest first. */
export const listDueThreadHeartbeats = (nowIso: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const rows = yield* sql<ThreadHeartbeatRow>`
      SELECT thread_id, prompt, delay_seconds, recurring, active, next_fire_at, last_fired_at, last_skipped_at
      FROM thread_heartbeats
      WHERE active = 1 AND next_fire_at <= ${nowIso}
      ORDER BY next_fire_at, thread_id
      LIMIT ${DUE_BATCH_LIMIT}
    `;
    return rows.map(toHeartbeat);
  });

/**
 * Compare-and-set for one tick outcome. The update applies only if the row
 * still has `expectedNextFireAt` and is active, so a heartbeat that was set or
 * cleared while the tick ran is not overwritten. Returns false in that case.
 */
export const recordThreadHeartbeatTick = (input: {
  readonly threadId: string;
  readonly expectedNextFireAt: string;
  readonly active: boolean;
  readonly nextFireAt: string;
  readonly firedAt: string | null;
  readonly skippedAt: string | null;
  readonly nowIso: string;
}) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const rows = yield* sql<{ readonly thread_id: string }>`
      UPDATE thread_heartbeats
      SET active = ${input.active ? 1 : 0},
          next_fire_at = ${input.nextFireAt},
          last_fired_at = COALESCE(${input.firedAt}, last_fired_at),
          last_skipped_at = COALESCE(${input.skippedAt}, last_skipped_at),
          updated_at = ${input.nowIso}
      WHERE thread_id = ${input.threadId}
        AND active = 1
        AND next_fire_at = ${input.expectedNextFireAt}
      RETURNING thread_id
    `;
    return rows.length > 0;
  });
