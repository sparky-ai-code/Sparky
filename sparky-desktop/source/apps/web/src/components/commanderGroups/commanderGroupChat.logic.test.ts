import { describe, expect, it } from "vite-plus/test";

import {
  buildChatBubbles,
  isAwaitingReply,
  TYPING_TIMEOUT_MS,
  type GroupChatEvent,
} from "./commanderGroupChat.logic";

const user = (id: string, text: string, at: string): GroupChatEvent => ({
  type: "message",
  id,
  groupId: "g1",
  author: { kind: "user" },
  text,
  role: "user",
  replyToId: null,
  createdAt: at,
});

const commander = (
  id: string,
  text: string,
  at: string,
  role: "ack" | "reply",
  replyToId: string | null = null,
): GroupChatEvent => ({
  type: "message",
  id,
  groupId: "g1",
  author: { kind: "commander", commanderId: "c1" },
  text,
  role,
  replyToId,
  createdAt: at,
});

describe("buildChatBubbles", () => {
  it("puts the tail on the last bubble of each run from one side", () => {
    const bubbles = buildChatBubbles([
      user("u1", "hi", "2026-01-01T00:00:01Z"),
      user("u2", "there", "2026-01-01T00:00:02Z"),
      commander("c1", "hello", "2026-01-01T00:00:03Z", "ack"),
      commander("c2", "how can I help", "2026-01-01T00:00:04Z", "reply"),
    ]);
    expect(bubbles.map((b) => b.tail)).toEqual([false, true, false, true]);
  });

  it("marks only the newest outgoing message with a receipt", () => {
    const bubbles = buildChatBubbles([
      user("u1", "one", "2026-01-01T00:00:01Z"),
      commander("c1", "ok", "2026-01-01T00:00:02Z", "ack"),
      user("u2", "two", "2026-01-01T00:00:03Z"),
      commander("c2", "sure", "2026-01-01T00:00:04Z", "reply"),
    ]);
    expect(bubbles.map((b) => b.receipt)).toEqual([false, false, false, false]);

    const sentLast = buildChatBubbles([
      user("u1", "one", "2026-01-01T00:00:01Z"),
      commander("c1", "ok", "2026-01-01T00:00:02Z", "ack"),
      user("u2", "two", "2026-01-01T00:00:03Z"),
    ]);
    expect(sentLast.map((b) => b.receipt)).toEqual([false, false, true]);
  });

  it("attaches tapbacks to their target and drops duplicates from one commander", () => {
    const bubbles = buildChatBubbles([
      user("u1", "funny", "2026-01-01T00:00:01Z"),
      {
        type: "reaction",
        id: "r1",
        groupId: "g1",
        targetMessageId: "u1",
        commanderId: "c1",
        tapback: "laugh",
        createdAt: "2026-01-01T00:00:02Z",
      },
      {
        type: "reaction",
        id: "r2",
        groupId: "g1",
        targetMessageId: "u1",
        commanderId: "c1",
        tapback: "laugh",
        createdAt: "2026-01-01T00:00:03Z",
      },
    ]);
    expect(bubbles[0]?.reactions).toEqual(["😂"]);
  });

  it("shows emoji-only text as jumbo", () => {
    const bubbles = buildChatBubbles([user("u1", "🔥", "2026-01-01T00:00:01Z")]);
    expect(bubbles[0]?.jumbo).toBe(true);
  });
});

describe("isAwaitingReply", () => {
  const sentAt = "2026-01-01T00:00:00Z";
  const sentMs = Date.parse(sentAt);

  it("is true after the user sends and before a reply", () => {
    expect(isAwaitingReply([user("u1", "hi", sentAt)], sentMs + 1000)).toBe(true);
  });

  it("is false once a reply follows the user's message", () => {
    const events = [
      user("u1", "hi", sentAt),
      commander("c1", "ok", "2026-01-01T00:00:02Z", "ack"),
      commander("c2", "hello", "2026-01-01T00:00:05Z", "reply", "u1"),
    ];
    expect(isAwaitingReply(events, sentMs + 6000)).toBe(false);
  });

  it("stops waiting after the timeout", () => {
    expect(isAwaitingReply([user("u1", "hi", sentAt)], sentMs + TYPING_TIMEOUT_MS)).toBe(false);
  });
});
