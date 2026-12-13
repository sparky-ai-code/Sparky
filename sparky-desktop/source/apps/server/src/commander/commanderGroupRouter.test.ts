import { describe, expect, it } from "vite-plus/test";

import type { CommanderGroupEvent } from "@sparky/contracts";

import { makeCommanderGroupRouter, TAPBACK_ON_FAILURE, TAPBACK_ON_SUCCESS } from "./commanderGroupRouter.ts";
import { ACK_LINES, GROUP_FAILURE_LINE } from "./commanderGroupRelevance.ts";

const focuses: Record<string, { name: string; title: string } | null> = {
  "cmd-deploy": { name: "Deploy", title: "Deploy the staging server" },
  "cmd-writer": { name: "Writer", title: "Write blog posts" },
  "cmd-gone": null,
};

function harness(options: { asks?: Record<string, string | Error>; members?: string[] | null } = {}) {
  const events: CommanderGroupEvent[] = [];
  const asked: Array<{ commanderId: string; text: string }> = [];
  let counter = 0;
  const router = makeCommanderGroupRouter({
    membersOf: async () => (options.members === undefined ? ["cmd-deploy", "cmd-writer", "cmd-gone"] : options.members),
    focusOf: async (commanderId) => focuses[commanderId] ?? null,
    appendEvent: async (event) => {
      events.push(event);
    },
    ask: async (commanderId, text) => {
      asked.push({ commanderId, text });
      const answer = options.asks?.[commanderId] ?? "Staging is deployed.";
      if (answer instanceof Error) throw answer;
      return answer;
    },
    newId: () => `id-${++counter}`,
    now: () => "2026-12-13T00:00:00.000Z",
  });
  return { router, events, asked };
}

describe("makeCommanderGroupRouter", () => {
  it("rejects an empty message without writing anything", async () => {
    const { router, events } = harness();
    await expect(router.sendUserMessage({ groupId: "g1", text: "   " })).rejects.toThrow("empty");
    expect(events).toEqual([]);
  });

  it("rejects a group that does not exist", async () => {
    const { router, events } = harness({ members: null });
    await expect(router.sendUserMessage({ groupId: "nope", text: "deploy it" })).rejects.toThrow("not found");
    expect(events).toEqual([]);
  });

  it("stores the user message first, with the text trimmed", async () => {
    const { router, events } = harness();
    const { event } = await router.sendUserMessage({ groupId: "g1", text: "  deploy the staging server  " });
    expect(events[0]).toEqual(event);
    expect(event).toMatchObject({
      type: "message",
      role: "user",
      author: { kind: "user" },
      text: "deploy the staging server",
      replyToId: null,
    });
  });

  it("acknowledges, runs the task, then replies and reacts for a relevant Commander only", async () => {
    const { router, events, asked } = harness();
    const { event, done } = await router.sendUserMessage({ groupId: "g1", text: "deploy the staging server" });
    await done;

    // Only the deploy Commander is relevant; the writer and the removed one stay silent.
    expect(asked.map((entry) => entry.commanderId)).toEqual(["cmd-deploy"]);
    const ack = events.find((entry) => entry.type === "message" && entry.role === "ack");
    expect(ack).toMatchObject({
      type: "message",
      role: "ack",
      author: { kind: "commander", commanderId: "cmd-deploy" },
      replyToId: event.id,
    });
    expect(ACK_LINES).toContain((ack as { text: string }).text);

    const reply = events.find((entry) => entry.type === "message" && entry.role === "reply");
    expect(reply).toMatchObject({
      text: "Staging is deployed.",
      author: { kind: "commander", commanderId: "cmd-deploy" },
      replyToId: event.id,
    });
    expect(events.find((entry) => entry.type === "reaction")).toMatchObject({
      type: "reaction",
      targetMessageId: event.id,
      commanderId: "cmd-deploy",
      tapback: TAPBACK_ON_SUCCESS,
    });
  });

  it("posts the ack before the result, so the group sees the line while the work runs", async () => {
    const { router, events } = harness();
    const { done } = await router.sendUserMessage({ groupId: "g1", text: "deploy the staging server" });
    await done;
    const roles = events.map((entry) => (entry.type === "message" ? entry.role : entry.type));
    expect(roles).toEqual(["user", "ack", "reply", "reaction"]);
  });

  it("gives a group-safe failure line and a dislike tapback when the work fails", async () => {
    const { router, events } = harness({ asks: { "cmd-deploy": new Error("provider exploded: secret") } });
    const { done } = await router.sendUserMessage({ groupId: "g1", text: "deploy the staging server" });
    await done;
    const reply = events.find((entry) => entry.type === "message" && entry.role === "reply");
    expect(reply).toMatchObject({ text: GROUP_FAILURE_LINE });
    expect(JSON.stringify(events)).not.toContain("provider exploded");
    expect(events.find((entry) => entry.type === "reaction")).toMatchObject({ tapback: TAPBACK_ON_FAILURE });
  });

  it("uses 'Done.' when the Commander's reply is empty", async () => {
    const { router, events } = harness({ asks: { "cmd-deploy": "   " } });
    const { done } = await router.sendUserMessage({ groupId: "g1", text: "deploy the staging server" });
    await done;
    expect(events.find((entry) => entry.type === "message" && entry.role === "reply")).toMatchObject({ text: "Done." });
  });

  it("writes only message and reaction events to the group", async () => {
    const { router, events } = harness();
    const { done } = await router.sendUserMessage({ groupId: "g1", text: "deploy the staging server" });
    await done;
    for (const event of events) {
      expect(["message", "reaction"]).toContain(event.type);
    }
  });

  it("sends nothing from the Commander when no member is relevant", async () => {
    const { router, events, asked } = harness();
    const { done } = await router.sendUserMessage({ groupId: "g1", text: "thanks, sounds good" });
    await done;
    expect(asked).toEqual([]);
    expect(events.map((entry) => (entry.type === "message" ? entry.role : entry.type))).toEqual(["user"]);
  });
});
