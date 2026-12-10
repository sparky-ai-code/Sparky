import * as SqlClient from "effect/unstable/sql/SqlClient";
import * as SqlSchema from "effect/unstable/sql/SqlSchema";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";
import { ChatAttachment, IsoDateTime, MessageId, ThreadId } from "@sparky/contracts";

import { toPersistenceSqlError } from "../Errors.ts";
import {
  GetProjectionThreadMessageInput,
  ProjectionThreadMessageRepository,
  type ProjectionThreadMessageRepositoryShape,
  DeleteProjectionThreadMessagesInput,
  ListProjectionThreadMessagesInput,
  ProjectionThreadMessage,
  ProjectionThreadMessageSearchHit,
} from "../Services/ProjectionThreadMessages.ts";

/** Escape LIKE wildcards so user input is matched literally (paired with `ESCAPE '\'`). */
function escapeLikeWildcards(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

/**
 * SQLite's LOWER() and LIKE only fold ASCII case, so non-ASCII queries skip the
 * SQL prefilter and are matched in JavaScript with Unicode-aware case folding.
 */
function isAsciiOnly(value: string): boolean {
  return /^[\x20-\x7e]*$/.test(value);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const SNIPPET_CONTEXT_CHARS = 60;
const SNIPPET_LENGTH_CHARS = 160;

const SearchProjectionThreadMessageRowsInput = Schema.Struct({
  /** LIKE pattern for ASCII queries; null means no SQL prefilter. */
  likePattern: Schema.NullOr(Schema.String),
  /** Row cap for SQL; -1 (no limit) when matching happens in JavaScript. */
  sqlLimit: Schema.Number,
});

const SearchProjectionThreadMessageRow = Schema.Struct({
  threadId: ThreadId,
  messageId: MessageId,
  text: Schema.String,
  createdAt: IsoDateTime,
});

function buildSnippet(text: string, matchIndex: number): string {
  let start = Math.max(0, matchIndex - SNIPPET_CONTEXT_CHARS);
  let end = Math.min(text.length, start + SNIPPET_LENGTH_CHARS);
  // Do not split a UTF-16 surrogate pair at either edge.
  if (start > 0 && isLowSurrogate(text.charCodeAt(start))) {
    start += 1;
  }
  if (end < text.length && isHighSurrogate(text.charCodeAt(end - 1))) {
    end -= 1;
  }
  return text.slice(start, end).replace(/[\r\n]/g, " ");
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/** Filters candidate rows with Unicode-aware case-insensitive matching, newest first. */
function toSearchHits(
  rows: ReadonlyArray<Schema.Schema.Type<typeof SearchProjectionThreadMessageRow>>,
  query: string,
  limit: number,
): ReadonlyArray<ProjectionThreadMessageSearchHit> {
  const pattern = new RegExp(escapeRegExp(query), "iu");
  const hits: ProjectionThreadMessageSearchHit[] = [];
  for (const row of rows) {
    if (hits.length >= limit) {
      break;
    }
    const match = pattern.exec(row.text);
    if (match === null) {
      continue;
    }
    hits.push({
      threadId: row.threadId,
      messageId: row.messageId,
      snippet: buildSnippet(row.text, match.index),
      createdAt: row.createdAt,
    });
  }
  return hits;
}

const ProjectionThreadMessageDbRowSchema = ProjectionThreadMessage.mapFields(
  Struct.assign({
    hidden: Schema.Number,
    isStreaming: Schema.Number,
    attachments: Schema.NullOr(Schema.fromJsonString(Schema.Array(ChatAttachment))),
  }),
);

function toProjectionThreadMessage(
  row: Schema.Schema.Type<typeof ProjectionThreadMessageDbRowSchema>,
): ProjectionThreadMessage {
  return {
    messageId: row.messageId,
    threadId: row.threadId,
    turnId: row.turnId,
    role: row.role,
    text: row.text,
    isStreaming: row.isStreaming === 1,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ...(row.hidden === 1 ? { hidden: true } : {}),
    ...(row.attachments !== null ? { attachments: row.attachments } : {}),
  };
}

const makeProjectionThreadMessageRepository = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const upsertProjectionThreadMessageRow = SqlSchema.void({
    Request: ProjectionThreadMessage,
    execute: (row) => {
      const nextAttachmentsJson =
        row.attachments !== undefined ? JSON.stringify(row.attachments) : null;
      return sql`
        INSERT INTO projection_thread_messages (
          message_id,
          thread_id,
          turn_id,
          role,
          text,
          attachments_json,
          is_streaming,
          hidden,
          created_at,
          updated_at
        )
        VALUES (
          ${row.messageId},
          ${row.threadId},
          ${row.turnId},
          ${row.role},
          ${row.text},
          COALESCE(
            ${nextAttachmentsJson},
            (
              SELECT attachments_json
              FROM projection_thread_messages
              WHERE message_id = ${row.messageId}
            )
          ),
          ${row.isStreaming ? 1 : 0},
          ${row.hidden === true ? 1 : 0},
          ${row.createdAt},
          ${row.updatedAt}
        )
        ON CONFLICT (message_id)
        DO UPDATE SET
          thread_id = excluded.thread_id,
          hidden = excluded.hidden,
          turn_id = excluded.turn_id,
          role = excluded.role,
          text = excluded.text,
          attachments_json = COALESCE(
            excluded.attachments_json,
            projection_thread_messages.attachments_json
          ),
          is_streaming = excluded.is_streaming,
          created_at = excluded.created_at,
          updated_at = excluded.updated_at
      `;
    },
  });

  const appendStreamingDeltaRow = SqlSchema.void({
    Request: ProjectionThreadMessage,
    execute: (row) =>
      sql`
        INSERT INTO projection_thread_messages (
          message_id,
          thread_id,
          turn_id,
          role,
          text,
          is_streaming,
          hidden,
          created_at,
          updated_at
        )
        VALUES (
          ${row.messageId},
          ${row.threadId},
          ${row.turnId},
          ${row.role},
          ${row.text},
          1,
          ${row.hidden === true ? 1 : 0},
          ${row.createdAt},
          ${row.updatedAt}
        )
        ON CONFLICT (message_id)
        DO UPDATE SET
          text = projection_thread_messages.text || excluded.text,
          is_streaming = 1,
          updated_at = excluded.updated_at
      `,
  });

  const getProjectionThreadMessageRow = SqlSchema.findOneOption({
    Request: GetProjectionThreadMessageInput,
    Result: ProjectionThreadMessageDbRowSchema,
    execute: ({ messageId }) =>
      sql`
        SELECT
          message_id AS "messageId",
          thread_id AS "threadId",
          turn_id AS "turnId",
          role,
          text,
          attachments_json AS "attachments",
          is_streaming AS "isStreaming",
          hidden AS "hidden",
          created_at AS "createdAt",
          updated_at AS "updatedAt"
        FROM projection_thread_messages
        WHERE message_id = ${messageId}
        LIMIT 1
      `,
  });

  const listProjectionThreadMessageRows = SqlSchema.findAll({
    Request: ListProjectionThreadMessagesInput,
    Result: ProjectionThreadMessageDbRowSchema,
    execute: ({ threadId }) =>
      sql`
        SELECT
          message_id AS "messageId",
          thread_id AS "threadId",
          turn_id AS "turnId",
          role,
          text,
          attachments_json AS "attachments",
          is_streaming AS "isStreaming",
          hidden AS "hidden",
          created_at AS "createdAt",
          updated_at AS "updatedAt"
        FROM projection_thread_messages
        WHERE thread_id = ${threadId}
        ORDER BY created_at ASC, message_id ASC
      `,
  });

  // Commander-internal messages (hidden = 1) and messages in archived, deleted,
  // or hidden threads are not openable from the palette, so they are dropped
  // before ORDER BY and LIMIT. Messages without a thread row (LEFT JOIN miss)
  // are kept.
  const searchProjectionThreadMessageRows = SqlSchema.findAll({
    Request: SearchProjectionThreadMessageRowsInput,
    Result: SearchProjectionThreadMessageRow,
    execute: ({ likePattern, sqlLimit }) =>
      sql`
        SELECT
          m.thread_id AS "threadId",
          m.message_id AS "messageId",
          m.text AS "text",
          m.created_at AS "createdAt"
        FROM projection_thread_messages AS m
        LEFT JOIN projection_threads AS t ON t.thread_id = m.thread_id
        WHERE m.hidden = 0
          AND (
            t.thread_id IS NULL
            OR (t.deleted_at IS NULL AND t.archived_at IS NULL AND t.hidden = 0)
          )
          AND (${likePattern} IS NULL OR m.text LIKE ${likePattern} ESCAPE '\\')
        ORDER BY m.updated_at DESC, m.message_id ASC
        LIMIT ${sqlLimit}
      `,
  });

  const deleteProjectionThreadMessageRows = SqlSchema.void({
    Request: DeleteProjectionThreadMessagesInput,
    execute: ({ threadId }) =>
      sql`
        DELETE FROM projection_thread_messages
        WHERE thread_id = ${threadId}
      `,
  });

  const upsert: ProjectionThreadMessageRepositoryShape["upsert"] = (row) =>
    upsertProjectionThreadMessageRow(row).pipe(
      Effect.mapError(toPersistenceSqlError("ProjectionThreadMessageRepository.upsert:query")),
    );

  const appendStreamingDelta: ProjectionThreadMessageRepositoryShape["appendStreamingDelta"] = (
    row,
  ) =>
    appendStreamingDeltaRow(row).pipe(
      Effect.mapError(
        toPersistenceSqlError("ProjectionThreadMessageRepository.appendStreamingDelta:query"),
      ),
    );

  const getByMessageId: ProjectionThreadMessageRepositoryShape["getByMessageId"] = (input) =>
    getProjectionThreadMessageRow(input).pipe(
      Effect.mapError(
        toPersistenceSqlError("ProjectionThreadMessageRepository.getByMessageId:query"),
      ),
      Effect.map(Option.map(toProjectionThreadMessage)),
    );

  const listByThreadId: ProjectionThreadMessageRepositoryShape["listByThreadId"] = (input) =>
    listProjectionThreadMessageRows(input).pipe(
      Effect.mapError(
        toPersistenceSqlError("ProjectionThreadMessageRepository.listByThreadId:query"),
      ),
      Effect.map((rows) => rows.map(toProjectionThreadMessage)),
    );

  const searchByText: ProjectionThreadMessageRepositoryShape["searchByText"] = (input) => {
    if (input.query.length === 0) {
      return Effect.succeed([]);
    }
    const likePattern = isAsciiOnly(input.query) ? `%${escapeLikeWildcards(input.query)}%` : null;
    return searchProjectionThreadMessageRows({
      likePattern,
      sqlLimit: likePattern === null ? -1 : input.limit,
    }).pipe(
      Effect.map((rows) => toSearchHits(rows, input.query, input.limit)),
      Effect.mapError(
        toPersistenceSqlError("ProjectionThreadMessageRepository.searchByText:query"),
      ),
    );
  };

  const deleteByThreadId: ProjectionThreadMessageRepositoryShape["deleteByThreadId"] = (input) =>
    deleteProjectionThreadMessageRows(input).pipe(
      Effect.mapError(
        toPersistenceSqlError("ProjectionThreadMessageRepository.deleteByThreadId:query"),
      ),
    );

  return {
    upsert,
    appendStreamingDelta,
    getByMessageId,
    listByThreadId,
    searchByText,
    deleteByThreadId,
  } satisfies ProjectionThreadMessageRepositoryShape;
});

export const ProjectionThreadMessageRepositoryLive = Layer.effect(
  ProjectionThreadMessageRepository,
  makeProjectionThreadMessageRepository,
);
