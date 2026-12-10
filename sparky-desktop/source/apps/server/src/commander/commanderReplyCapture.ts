/**
 * Reads back the reply of one Commander turn, for server-side requests that need
 * the text (re-command asks for a summary this way).
 *
 * A request registers its turn message id before it is queued. The reply is
 * captured only from the turn that message starts, so a reply to another queued
 * message can never be taken for it. The finish signal is the same one the inbox
 * uses: the next completed assistant message, or a session that ended in error.
 *
 * Two details keep the reply correct:
 * - The completed assistant message carries no text (its text arrives as streaming
 *   deltas), so the text is accumulated from those deltas by message id.
 * - A turn that was already running when the request was armed can finish after
 *   that. Assistant messages seen before arming are excluded, so such a finish
 *   never settles the request. A running turn that had not streamed anything yet
 *   at arming time cannot be told apart by this check.
 *
 * @module commander/commanderReplyCapture
 */

/** Assistant messages remembered per Commander, and deltas kept while streaming. */
const MAX_TRACKED_MESSAGES = 200;

export interface CommanderReplyCapture {
  /** Wait for the reply to the turn started by `messageId`. Rejects if that turn errors. */
  readonly expect: (messageId: string) => Promise<string>;
  /** Called when the turn for `messageId` starts on the Commander thread. Arms the capture. */
  readonly turnStarted: (commanderId: string, messageId: string) => void;
  /** Called for each assistant message event: streaming deltas and completions. */
  readonly observeAssistant: (
    commanderId: string,
    messageId: string,
    text: string,
    streaming: boolean,
  ) => void;
  /**
   * Called when a Commander thread finishes a reply. `messageId` is null for a session
   * error. Captures the reply if a turn is armed and the message was not seen before arming.
   */
  readonly replyFinished: (
    commanderId: string,
    messageId: string | null,
    output: string,
    errored: boolean,
  ) => void;
  /** Drop a request that never reached a turn (for example, it timed out in the queue). */
  readonly forget: (messageId: string) => void;
}

interface Pending {
  readonly resolve: (output: string) => void;
  readonly reject: (error: Error) => void;
}

interface Armed {
  readonly requestId: string;
  /** Assistant messages that already existed when the request was armed. */
  readonly excluded: ReadonlySet<string>;
}

/** Keep a Map or Set below `limit` by dropping the oldest entries. */
function trim<K, V>(map: Map<K, V>, limit: number): void {
  for (const key of map.keys()) {
    if (map.size <= limit) return;
    map.delete(key);
  }
}

export function makeCommanderReplyCapture(): CommanderReplyCapture {
  const pending = new Map<string, Pending>();
  // The request whose turn is running now, keyed by Commander thread id.
  const running = new Map<string, Armed>();
  // Assistant message ids seen per Commander, in arrival order.
  const seen = new Map<string, Set<string>>();
  // Streamed text per assistant message id, until that message finishes.
  const streamed = new Map<string, string>();

  return {
    expect: (messageId) => {
      const reply = new Promise<string>((resolve, reject) => {
        pending.set(messageId, { resolve, reject });
      });
      // The caller awaits the reply. This keeps an unawaited rejection from surfacing as unhandled.
      reply.catch(() => undefined);
      return reply;
    },

    turnStarted: (commanderId, messageId) => {
      if (!pending.has(messageId)) return;
      running.set(commanderId, {
        requestId: messageId,
        excluded: new Set(seen.get(commanderId) ?? []),
      });
    },

    observeAssistant: (commanderId, messageId, text, streaming) => {
      const ids = seen.get(commanderId) ?? new Set<string>();
      ids.add(messageId);
      seen.set(commanderId, ids);
      if (ids.size > MAX_TRACKED_MESSAGES) {
        const oldest = ids.values().next().value;
        if (oldest !== undefined) ids.delete(oldest);
      }
      if (streaming && text.length > 0) {
        streamed.set(messageId, (streamed.get(messageId) ?? "") + text);
        trim(streamed, MAX_TRACKED_MESSAGES);
      }
    },

    replyFinished: (commanderId, messageId, output, errored) => {
      const armed = running.get(commanderId);
      if (armed === undefined) return;
      // A message that existed before arming belongs to an earlier turn. It must not settle this request.
      if (messageId !== null && armed.excluded.has(messageId)) return;
      running.delete(commanderId);
      const request = pending.get(armed.requestId);
      pending.delete(armed.requestId);
      // The completion event carries no text. Read the text streamed for this message first.
      const streamedText = messageId !== null ? (streamed.get(messageId) ?? "") : "";
      if (messageId !== null) streamed.delete(messageId);
      if (!request) return;
      if (errored) {
        request.reject(new Error(output));
        return;
      }
      request.resolve(output.length > 0 ? output : streamedText);
    },

    forget: (messageId) => {
      pending.delete(messageId);
    },
  };
}
