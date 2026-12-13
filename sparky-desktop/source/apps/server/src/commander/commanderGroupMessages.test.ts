// @effect-diagnostics nodeBuiltinImport:off
import * as NodeFS from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import type { CommanderGroupEvent } from "@sparky/contracts";

import { publishCommanderGroupEvent, subscribeCommanderGroupEvents } from "./commanderGroupEventStream.ts";
import {
  createCommanderGroupTranscript,
  getCommanderGroupTranscript,
  pageCommanderGroupEvents,
} from "./commanderGroupTranscript.ts";

function messageEvent(groupId: string, id: string, text: string): CommanderGroupEvent {
  return {
    type: "message",
    id,
    groupId,
    author: { kind: "user" },
    text,
    role: "user",
    replyToId: null,
    createdAt: "2026-12-13T10:00:00.000Z",
  };
}

describe("pageCommanderGroupEvents", () => {
  const all = [messageEvent("g1", "a", "one"), messageEvent("g1", "b", "two"), messageEvent("g1", "c", "three")];

  it("returns the whole transcript when no cursor is given", () => {
    const page = pageCommanderGroupEvents(all, undefined);
    expect(page.events).toHaveLength(3);
    expect(page.nextCursor).toBe("3");
  });

  it("returns only events after the cursor", () => {
    const page = pageCommanderGroupEvents(all, "2");
    expect(page.events.map((event) => event.id)).toEqual(["c"]);
    expect(page.nextCursor).toBe("3");
  });

  it("returns an empty page at the end, keeping the cursor", () => {
    const page = pageCommanderGroupEvents(all, "3");
    expect(page.events).toEqual([]);
    expect(page.nextCursor).toBe("3");
  });

  it("rejects a cursor that is not a non-negative integer", () => {
    expect(() => pageCommanderGroupEvents(all, "-1")).toThrow(/cursor/);
    expect(() => pageCommanderGroupEvents(all, "abc")).toThrow(/cursor/);
    expect(() => pageCommanderGroupEvents(all, "1.5")).toThrow(/cursor/);
  });
});

describe("group transcript delete and shared instance", () => {
  let root: string;

  beforeEach(async () => {
    root = await NodeFS.mkdtemp(NodePath.join(NodeOS.tmpdir(), "group-transcript-"));
  });

  afterEach(async () => {
    await NodeFS.rm(root, { recursive: true, force: true });
  });

  it("removes a group's transcript file and leaves others alone", async () => {
    const transcript = createCommanderGroupTranscript({ rootDir: root });
    await transcript.append(messageEvent("g1", "a", "keep me out"));
    await transcript.append(messageEvent("g2", "b", "keep me"));

    await transcript.remove("g1");

    expect(await transcript.list("g1")).toEqual([]);
    expect(await transcript.list("g2")).toHaveLength(1);
  });

  it("removing a group with no transcript is not an error", async () => {
    const transcript = createCommanderGroupTranscript({ rootDir: root });
    await expect(transcript.remove("never-written")).resolves.toBeUndefined();
  });

  it("returns the same instance for the same folder", () => {
    const first = getCommanderGroupTranscript({ rootDir: root });
    const second = getCommanderGroupTranscript({ rootDir: root });
    expect(second).toBe(first);
  });
});

describe("group event stream", () => {
  it("delivers each published event to subscribers until they unsubscribe", () => {
    const received: string[] = [];
    const unsubscribe = subscribeCommanderGroupEvents((event) => received.push(event.id));

    publishCommanderGroupEvent(messageEvent("g1", "first", "hi"));
    unsubscribe();
    publishCommanderGroupEvent(messageEvent("g1", "second", "hi"));

    expect(received).toEqual(["first"]);
  });

  it("keeps delivering to other subscribers when one throws", () => {
    const received: string[] = [];
    const unsubscribeBroken = subscribeCommanderGroupEvents(() => {
      throw new Error("broken subscriber");
    });
    const unsubscribeGood = subscribeCommanderGroupEvents((event) => received.push(event.id));

    publishCommanderGroupEvent(messageEvent("g1", "ping", "hi"));

    expect(received).toEqual(["ping"]);
    unsubscribeBroken();
    unsubscribeGood();
  });
});
