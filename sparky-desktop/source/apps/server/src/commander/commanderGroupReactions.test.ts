import { describe, expect, it } from "vite-plus/test";

import type { CommanderGroupEvent, CommanderGroupTapback } from "@sparky/contracts";

import {
  isUserTapbackActive,
  reactToCommanderGroupMessage,
  type CommanderGroupReactionPorts,
} from "./commanderGroupReactions.ts";

function userMessage(groupId: string, id: string): CommanderGroupEvent {
  return {
    type: "message",
    id,
    groupId,
    author: { kind: "user" },
    text: "deploy the staging server",
    role: "user",
    replyToId: null,
    createdAt: "2026-12-13T10:00:00.000Z",
  };
}

function harness(options: { groups?: string[]; events?: CommanderGroupEvent[] } = {}) {
  const groups = new Set(options.groups ?? ["g1"]);
  const events: CommanderGroupEvent[] = [...(options.events ?? [userMessage("g1", "m1")])];
  let counter = 0;
  const ports: CommanderGroupReactionPorts = {
    groupExists: async (groupId) => groups.has(groupId),
    listEvents: async () => [...events],
    appendEvent: async (event) => {
      events.push(event);
    },
    newId: () => `reaction-${++counter}`,
    now: () => "2026-12-13T11:00:00.000Z",
  };
  return {
    events,
    react: (input: { groupId: string; messageId: string; emoji: CommanderGroupTapback }) =>
      reactToCommanderGroupMessage(ports, input),
  };
}

describe("reactToCommanderGroupMessage", () => {
  it("stores a user tapback as a reaction with no Commander author", async () => {
    const { events, react } = harness();

    const reaction = await react({ groupId: "g1", messageId: "m1", emoji: "love" });

    expect(reaction).toEqual({
      type: "reaction",
      id: "reaction-1",
      groupId: "g1",
      targetMessageId: "m1",
      commanderId: null,
      tapback: "love",
      createdAt: "2026-12-13T11:00:00.000Z",
    });
    expect(events.at(-1)).toEqual(reaction);
  });

  it("removes the tapback when the same one is tapped again", async () => {
    const { events, react } = harness();
    await react({ groupId: "g1", messageId: "m1", emoji: "like" });

    const removal = await react({ groupId: "g1", messageId: "m1", emoji: "like" });

    expect(removal).toMatchObject({ type: "reaction", targetMessageId: "m1", tapback: "like", removed: true });
    expect(events).toHaveLength(3);
    expect(isUserTapbackActive(events, "m1", "like")).toBe(false);
  });

  it("adds the tapback again after it was removed", async () => {
    const { events, react } = harness();
    await react({ groupId: "g1", messageId: "m1", emoji: "laugh" });
    await react({ groupId: "g1", messageId: "m1", emoji: "laugh" });

    const readded = await react({ groupId: "g1", messageId: "m1", emoji: "laugh" });

    expect(readded.removed).toBeUndefined();
    expect(isUserTapbackActive(events, "m1", "laugh")).toBe(true);
  });

  it("toggles each tapback on a message separately", async () => {
    const { events, react } = harness();
    await react({ groupId: "g1", messageId: "m1", emoji: "love" });

    const second = await react({ groupId: "g1", messageId: "m1", emoji: "question" });

    expect(second.removed).toBeUndefined();
    expect(isUserTapbackActive(events, "m1", "love")).toBe(true);
    expect(isUserTapbackActive(events, "m1", "question")).toBe(true);
  });

  it("keeps two quick taps of the same tapback from both adding it", async () => {
    const { events, react } = harness();

    await Promise.all([
      react({ groupId: "g1", messageId: "m1", emoji: "dislike" }),
      react({ groupId: "g1", messageId: "m1", emoji: "dislike" }),
    ]);

    expect(events.filter((event) => event.type === "reaction")).toHaveLength(2);
    expect(isUserTapbackActive(events, "m1", "dislike")).toBe(false);
  });

  it("rejects a group that does not exist and writes nothing", async () => {
    const { events, react } = harness();
    await expect(react({ groupId: "nope", messageId: "m1", emoji: "love" })).rejects.toThrow("not found");
    expect(events).toHaveLength(1);
  });

  it("rejects a message that is not in the group", async () => {
    const { events, react } = harness();
    await expect(react({ groupId: "g1", messageId: "missing", emoji: "love" })).rejects.toThrow("not found");
    expect(events).toHaveLength(1);
  });

  it("rejects a target that is a reaction rather than a message", async () => {
    const { events, react } = harness();
    await react({ groupId: "g1", messageId: "m1", emoji: "love" });
    const reactionId = events.at(-1)?.id ?? "";

    await expect(react({ groupId: "g1", messageId: reactionId, emoji: "like" })).rejects.toThrow("not found");
    expect(events).toHaveLength(2);
  });
});

describe("isUserTapbackActive", () => {
  it("is false when nothing was tapped", () => {
    expect(isUserTapbackActive([userMessage("g1", "m1")], "m1", "love")).toBe(false);
  });

  it("ignores Commander tapbacks with the same kind", () => {
    const commanderLove: CommanderGroupEvent = {
      type: "reaction",
      id: "r1",
      groupId: "g1",
      targetMessageId: "m1",
      commanderId: "cmd-deploy",
      tapback: "love",
      createdAt: "2026-12-13T10:01:00.000Z",
    };
    expect(isUserTapbackActive([userMessage("g1", "m1"), commanderLove], "m1", "love")).toBe(false);
  });
});
