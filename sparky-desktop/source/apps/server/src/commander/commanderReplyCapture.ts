/**
 * Reads back the reply of one Commander turn, for server-side requests that need
 * the text (re-command asks for a summary this way).
 *
 * A request registers its turn message id before it is queued. The reply is
 * captured only from the turn that message starts, so a reply to another queued
 * message can never be taken for it. The request settles when that turn ends:
 * the session stops running with no active turn (see commanderTurnSignal.ts),
 * or the session errors. A completed assistant message alone does not settle it,
 * because a provider can finish a preamble before a tool call.
 *
 * Two details keep the reply correct:
 * - The completed assistant message carries no text (its text arrives as streaming
 *   deltas), so the text is accumulated from those deltas by message id.
 * - A turn that was already running when the request was armed can end after
 *   that. Assistant messages seen before arming are excluded, and an end only
 *   settles the request after this turn has itself reported running.
 *
 * @module commander/commanderReplyCapture
 */
import type { CommanderTurnSignal } from "./commanderTurnSignal.ts";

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
   * Called for each turn signal of a Commander thread (running, ended, errored).
   * Settles the armed request when its turn ends or errors.
   */
  readonly turnSignal: (commanderId: string, signal: CommanderTurnSignal) => void;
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
  /** Whether this turn has reported running since it was armed. */
  sawRunning: boolean;
  /** Text of the latest completed assistant message of this turn, or null if none yet. */
  latest: string | null;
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
  // Commanders whose session is running now. A request can join a turn that is already running.
  const runningNow = new Set<string>();

  const settle = (commanderId: string, armed: Armed, outcome: { output: string } | { error: string }) => {
    running.delete(commanderId);
    const request = pending.get(armed.requestId);
    pending.delete(armed.requestId);
    if (!request) return;
    if ("error" in outcome) request.reject(new Error(outcome.error));
    else request.resolve(outcome.output);
  };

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
        // A turn already running when the request arms will not report running again.
        sawRunning: runningNow.has(commanderId),
        latest: null,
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
      if (streaming) {
        if (text.length > 0) {
          streamed.set(messageId, (streamed.get(messageId) ?? "") + text);
          trim(streamed, MAX_TRACKED_MESSAGES);
        }
        return;
      }
      // A completed message: its text is the completion text, or the streamed deltas when it carries none.
      const streamedText = streamed.get(messageId) ?? "";
      streamed.delete(messageId);
      const armed = running.get(commanderId);
      if (armed === undefined || armed.excluded.has(messageId)) return;
      const completed = text.length > 0 ? text : streamedText;
      // Keep the latest non-empty reply, so a trailing empty message does not erase the summary.
      if (completed.length > 0) armed.latest = completed;
    },

    turnSignal: (commanderId, signal) => {
      // Tracked for every Commander, armed or not, so a later request knows a turn is running.
      if (signal.kind === "running") runningNow.add(commanderId);
      else runningNow.delete(commanderId);
      const armed = running.get(commanderId);
      if (armed === undefined) return;
      switch (signal.kind) {
        case "running":
          armed.sawRunning = true;
          return;
        case "ended":
          // An end seen before this turn reported running belongs to an earlier turn.
          if (!armed.sawRunning) return;
          settle(commanderId, armed, { output: armed.latest ?? "" });
          return;
        case "errored":
          settle(commanderId, armed, { error: signal.reason });
          return;
      }
    },

    forget: (messageId) => {
      pending.delete(messageId);
    },
  };
}
