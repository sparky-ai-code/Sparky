import * as Schema from "effect/Schema";

import { IsoDateTime, MessageId, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const THREAD_MESSAGE_SEARCH_DEFAULT_LIMIT = 20;
export const THREAD_MESSAGE_SEARCH_MAX_LIMIT = 50;

export const ThreadSearchMessagesInput = Schema.Struct({
  query: Schema.String,
  limit: Schema.optional(
    Schema.Int.check(
      Schema.isBetween({
        minimum: 1,
        maximum: THREAD_MESSAGE_SEARCH_MAX_LIMIT,
      }),
    ),
  ),
});
export type ThreadSearchMessagesInput = typeof ThreadSearchMessagesInput.Type;

export const ThreadSearchMessageHit = Schema.Struct({
  threadId: ThreadId,
  messageId: MessageId,
  /** Short excerpt of the message text centred on the first match. */
  snippet: Schema.String,
  createdAt: IsoDateTime,
});
export type ThreadSearchMessageHit = typeof ThreadSearchMessageHit.Type;

export const ThreadSearchMessagesResult = Schema.Struct({
  hits: Schema.Array(ThreadSearchMessageHit),
});
export type ThreadSearchMessagesResult = typeof ThreadSearchMessagesResult.Type;

export class ThreadSearchMessagesError extends Schema.TaggedErrorClass<ThreadSearchMessagesError>()(
  "ThreadSearchMessagesError",
  {
    message: TrimmedNonEmptyString,
    cause: Schema.optional(Schema.Defect()),
  },
) {}
