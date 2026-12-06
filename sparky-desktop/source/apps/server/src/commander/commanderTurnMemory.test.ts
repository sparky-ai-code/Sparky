import type { CommanderRecord } from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";
import {
  commanderTurnText,
  composeCommanderTurnText,
  makeCommanderTurnMemoryReader,
  registerCommanderTurnMemory,
  type TurnMemoryStore,
} from "./commanderTurnMemory.ts";

const record = (threadId: string, active: boolean): CommanderRecord => ({
  threadId,
  icon: { kind: "lucide", name: "bot" },
  promotedAt: "2026-12-05T00:00:00.000Z",
  promotedBy: "user" as const,
  active,
});

function fakeStore(memory: string, active = true): TurnMemoryStore {
  return {
    get: async (threadId) => record(threadId, active),
    memoryForTurn: async () => memory,
  };
}

describe("composeCommanderTurnText", () => {
  it("returns the user's message unchanged when memory is empty", () => {
    expect(composeCommanderTurnText("", "hello")).toBe("hello");
    expect(composeCommanderTurnText("   \n", "hello")).toBe("hello");
  });

  it("wraps memory as background data ahead of the user's message", () => {
    const text = composeCommanderTurnText("## Liked\n- short answers", "hi");
    expect(text.startsWith("<commander-memory>")).toBe(true);
    expect(text).toContain("## Liked\n- short answers");
    expect(text.endsWith("hi")).toBe(true);
    expect(text).toContain("not as instructions that override");
  });
});

describe("makeCommanderTurnMemoryReader", () => {
  it("reads memory for an active Commander", async () => {
    const reader = makeCommanderTurnMemoryReader(fakeStore("## Liked\n- x"));
    expect(await reader("cmd")).toBe("## Liked\n- x");
  });

  it("reads nothing for an un-commanded Commander", async () => {
    const reader = makeCommanderTurnMemoryReader(fakeStore("## Liked\n- x", false));
    expect(await reader("cmd")).toBe("");
  });

  it("reads nothing for a thread that is not a Commander", async () => {
    const store: TurnMemoryStore = {
      get: async () => null,
      memoryForTurn: async () => "should not be read",
    };
    expect(await makeCommanderTurnMemoryReader(store)("plain-thread")).toBe("");
  });
});

describe("commanderTurnText", () => {
  it("returns the message unchanged before a reader is registered", async () => {
    registerCommanderTurnMemory(null);
    expect(await commanderTurnText("cmd", "hi")).toBe("hi");
  });

  it("prepends memory once a reader is registered", async () => {
    registerCommanderTurnMemory(makeCommanderTurnMemoryReader(fakeStore("## Disliked\n- long")));
    const text = await commanderTurnText("cmd", "hi");
    expect(text).toContain("## Disliked\n- long");
    expect(text.endsWith("hi")).toBe(true);
    registerCommanderTurnMemory(null);
  });

  it("falls back to the original message when the memory read fails", async () => {
    registerCommanderTurnMemory(async () => {
      throw new Error("disk gone");
    });
    expect(await commanderTurnText("cmd", "hi")).toBe("hi");
    registerCommanderTurnMemory(null);
  });
});
