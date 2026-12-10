/**
 * Reads back the reply of one Commander turn, for server-side requests that need
 * the text (re-command asks for a summary this way).
 *
 * A request registers its turn message id before it is queued. The reply is
 * captured only from the turn that message starts, so a reply to another queued
 * message can never be taken for it. The finish signal is the same one the inbox
 * uses: the next completed assistant message, or a session that ended in error.
 *
 * @module commander/commanderReplyCapture
 */

export interface CommanderReplyCapture {
  /** Wait for the reply to the turn started by `messageId`. Rejects if that turn errors. */
  readonly expect: (messageId: string) => Promise<string>;
  /** Called when the turn for `messageId` starts on the Commander thread. */
  readonly turnStarted: (commanderId: string, messageId: string) => void;
  /** Called when a Commander thread finishes a reply. Captures it if a turn is armed. */
  readonly replyFinished: (commanderId: string, output: string, errored: boolean) => void;
  /** Drop a request that never reached a turn (for example, it timed out in the queue). */
  readonly forget: (messageId: string) => void;
}

interface Pending {
  readonly resolve: (output: string) => void;
  readonly reject: (error: Error) => void;
}

export function makeCommanderReplyCapture(): CommanderReplyCapture {
  const pending = new Map<string, Pending>();
  // The message whose turn is running now, keyed by Commander thread id.
  const running = new Map<string, string>();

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
      if (pending.has(messageId)) running.set(commanderId, messageId);
    },

    replyFinished: (commanderId, output, errored) => {
      const messageId = running.get(commanderId);
      if (messageId === undefined) return;
      running.delete(commanderId);
      const request = pending.get(messageId);
      pending.delete(messageId);
      if (!request) return;
      if (errored) {
        request.reject(new Error(output));
      } else {
        request.resolve(output);
      }
    },

    forget: (messageId) => {
      pending.delete(messageId);
    },
  };
}
