/**
 * Pure helpers for the group chat view. The view gets events from the server,
 * and these turn them into bubbles, tails, tapbacks and the typing state.
 * Event shapes come from the group event contract (type "message" or "reaction").
 */
import type {
  CommanderGroupEvent,
  CommanderGroupMessageEvent,
  CommanderGroupReactionEvent,
  CommanderGroupTapback,
} from "@sparky/contracts";

export type GroupTapback = CommanderGroupTapback;
export type GroupMessageEvent = CommanderGroupMessageEvent;
export type GroupReactionEvent = CommanderGroupReactionEvent;
export type GroupChatEvent = CommanderGroupEvent;

/**
 * Merges events for one group from any number of sources (history, live feed,
 * a send result). Keeps only this group's message and reaction events, drops
 * repeats by type and id, and orders the rest by time.
 */
export function mergeGroupEvents(
  groupId: string,
  ...sources: ReadonlyArray<ReadonlyArray<GroupChatEvent>>
): GroupChatEvent[] {
  const seen = new Set<string>();
  const merged: GroupChatEvent[] = [];
  for (const source of sources) {
    for (const event of source) {
      if (event.groupId !== groupId) continue;
      const key = `${event.type}:${event.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(event);
    }
  }
  return merged.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** The text a send would carry, or null when the draft is blank. */
export function draftToSend(draft: string): string | null {
  const text = draft.trim();
  return text.length > 0 ? text : null;
}

/** A reply that has not arrived within this long stops showing the typing indicator. */
export const TYPING_TIMEOUT_MS = 120_000;

const TAPBACK_EMOJI: Record<GroupTapback, string> = {
  love: "❤️",
  like: "👍",
  dislike: "👎",
  laugh: "😂",
  emphasize: "‼️",
  question: "❓",
};

export const TAPBACK_CHOICES: readonly GroupTapback[] = ["love", "like", "dislike", "laugh", "emphasize", "question"];

export function tapbackEmoji(tapback: GroupTapback): string {
  return TAPBACK_EMOJI[tapback];
}

export interface ChatBubble {
  readonly id: string;
  readonly text: string;
  readonly outgoing: boolean;
  readonly createdAt: string;
  /** Last bubble of a run from one side. Only it gets a tail. */
  readonly tail: boolean;
  /** Emoji-only text shows large, with no bubble colour. */
  readonly jumbo: boolean;
  /** Reactions on this bubble, as emoji, in the order they arrived. */
  readonly reactions: readonly string[];
  /** Shows "Delivered" under the newest message the user sent. */
  readonly receipt: boolean;
}

const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}|️|‍|\s)+$/u;

export function isEmojiOnly(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.length > 0 && EMOJI_ONLY.test(trimmed) && [...trimmed].length <= 6;
}

/**
 * Turns the event log into bubbles. Tool and other unknown events are skipped.
 * Reactions attach to their target message. An unknown tapback is dropped.
 */
export function buildChatBubbles(events: readonly GroupChatEvent[]): ChatBubble[] {
  const messages: GroupMessageEvent[] = [];
  const reactionsByTarget = new Map<string, string[]>();
  const seenReactionKeys = new Set<string>();

  const ordered = [...events].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const event of ordered) {
    if (event.type === "message") {
      messages.push(event);
    } else if (event.type === "reaction") {
      const emoji = TAPBACK_EMOJI[event.tapback];
      if (!emoji) continue;
      // The same commander can tapback the same message once.
      const key = `${event.targetMessageId}:${event.commanderId}:${event.tapback}`;
      if (seenReactionKeys.has(key)) continue;
      seenReactionKeys.add(key);
      const list = reactionsByTarget.get(event.targetMessageId) ?? [];
      list.push(emoji);
      reactionsByTarget.set(event.targetMessageId, list);
    }
  }

  const lastOutgoingId = [...messages].reverse().find((m) => m.author.kind === "user")?.id ?? null;

  return messages.map((message, index) => {
    const outgoing = message.author.kind === "user";
    const next = messages[index + 1];
    const nextOutgoing = next ? next.author.kind === "user" : null;
    const tail = next === undefined || nextOutgoing !== outgoing;
    return {
      id: message.id,
      text: message.text,
      outgoing,
      createdAt: message.createdAt,
      tail,
      jumbo: isEmojiOnly(message.text),
      reactions: reactionsByTarget.get(message.id) ?? [],
      receipt: outgoing && message.id === lastOutgoingId,
    };
  });
}

/**
 * True while the user's latest message has no commander reply yet. A reply is
 * a commander "reply" message after it. Stops after TYPING_TIMEOUT_MS.
 */
export function isAwaitingReply(events: readonly GroupChatEvent[], nowMs: number): boolean {
  let lastUserAt: number | null = null;
  let replyAfterUser = false;
  for (const event of events) {
    if (event.type !== "message") continue;
    const at = Date.parse(event.createdAt);
    if (Number.isNaN(at)) continue;
    if (event.author.kind === "user") {
      if (lastUserAt === null || at >= lastUserAt) {
        lastUserAt = at;
        replyAfterUser = false;
      }
    } else if (event.role === "reply" && lastUserAt !== null && at >= lastUserAt) {
      replyAfterUser = true;
    }
  }
  if (lastUserAt === null || replyAfterUser) return false;
  return nowMs - lastUserAt < TYPING_TIMEOUT_MS;
}
