import type { CommanderGroupEvent } from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";

import { appendRecentCommanderGroupEvent } from "./commanderGroupEvents.ts";

const event = (id: string): CommanderGroupEvent => ({
  type: "message",
  id,
  groupId: "g1",
  author: { kind: "user" },
  text: id,
  role: "user",
  replyToId: null,
  createdAt: "2026-01-01T00:00:00.000Z",
});

describe("appendRecentCommanderGroupEvent", () => {
  it("appends in arrival order", () => {
    const list = appendRecentCommanderGroupEvent([event("a")], event("b"));
    expect(list.map((e) => e.id)).toEqual(["a", "b"]);
  });

  it("keeps only the newest events past the limit", () => {
    let list: ReadonlyArray<CommanderGroupEvent> = [];
    for (const id of ["a", "b", "c", "d"]) {
      list = appendRecentCommanderGroupEvent(list, event(id), 3);
    }
    expect(list.map((e) => e.id)).toEqual(["b", "c", "d"]);
  });

  it("does not change the list it was given", () => {
    const before: ReadonlyArray<CommanderGroupEvent> = [event("a")];
    appendRecentCommanderGroupEvent(before, event("b"));
    expect(before.map((e) => e.id)).toEqual(["a"]);
  });
});
