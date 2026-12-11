import type { CommanderRecommandEvent, ModelSelection } from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";
import {
  buildHandoverText,
  buildRecommandSummaryPrompt,
  makeCommanderRecommandHandler,
  recentVisibleMessages,
  RECOMMAND_RECENT_MESSAGE_COUNT,
  subscribeCommanderRecommand,
  type RecommandPorts,
  type RecommandThreadSnapshot,
} from "./commanderRecommand.ts";

const modelSelection = { instanceId: "sparky", model: "m" } as unknown as ModelSelection;

const thread: RecommandThreadSnapshot = {
  title: "Ops",
  projectId: "p1",
  runtimeMode: "full-access",
  modelSelection,
  branch: null,
  worktreePath: null,
  messages: [
    { role: "user", text: "first" },
    { role: "assistant", text: "hidden inbox reply", hidden: true },
    { role: "assistant", text: "   " },
    { role: "user", text: "last message" },
  ],
};

function fakePorts(overrides: Partial<RecommandPorts> = {}) {
  const calls: string[] = [];
  const ports: RecommandPorts = {
    readThread: async () => thread,
    isActive: async () => true,
    ask: async (commanderId) => {
      calls.push(`ask:${commanderId}`);
      return commanderId === "old" ? "  the summary  " : "ack";
    },
    createThread: async (input) => {
      calls.push(`create:${input.threadId}`);
    },
    handOver: async (from, to) => {
      calls.push(`handOver:${from}->${to}`);
    },
    moveTriggers: async (from, to) => {
      calls.push(`moveTriggers:${from}->${to}`);
    },
    undoHandOver: async (from, to) => {
      calls.push(`undoHandOver:${from}->${to}`);
    },
    newId: () => "new",
    now: () => "2026-12-10T00:00:00.000Z",
    ...overrides,
  };
  return { ports, calls };
}

function collectEvents(): { events: CommanderRecommandEvent[]; stop: () => void } {
  const events: CommanderRecommandEvent[] = [];
  const stop = subscribeCommanderRecommand((event) => events.push(event));
  return { events, stop };
}

describe("buildHandoverText", () => {
  it("carries the summary and the last visible message, and skips hidden and empty ones", () => {
    const text = buildHandoverText({ summary: "the summary", messages: thread.messages });
    expect(text).toContain("<summary>\nthe summary\n</summary>");
    expect(text).toContain("last message");
    expect(text).not.toContain("hidden inbox reply");
  });

  it("keeps only the last few visible messages, oldest first", () => {
    const messages = Array.from({ length: 12 }, (_, index) => ({ role: "user", text: `m${index}` }));
    const recent = recentVisibleMessages(messages);
    expect(recent).toHaveLength(RECOMMAND_RECENT_MESSAGE_COUNT);
    expect(recent[recent.length - 1]?.text).toBe("m11");
    expect(recent[0]?.text).toBe(`m${12 - RECOMMAND_RECENT_MESSAGE_COUNT}`);
  });

  it("states the summary headings the prompt asks for", () => {
    const prompt = buildRecommandSummaryPrompt();
    for (const heading of ["Work done", "Agents running now", "What to continue", "How to respond to the user"]) {
      expect(prompt).toContain(heading);
    }
  });
});

describe("makeCommanderRecommandHandler", () => {
  it("asks for a summary, hands the thread over, and reports done", async () => {
    const { ports, calls } = fakePorts();
    const { events, stop } = collectEvents();
    try {
      const result = await makeCommanderRecommandHandler(ports)("old");
      expect(result).toEqual({ threadId: "old", newThreadId: "new" });
      expect(calls).toEqual([
        "ask:old",
        "create:new",
        "ask:new",
        "handOver:old->new",
        "moveTriggers:old->new",
      ]);
      expect(events.map((event) => event.status)).toEqual(["running", "done"]);
      expect(events[1]?.newThreadId).toBe("new");
    } finally {
      stop();
    }
  });

  it("sends the user messages the old thread accepted during the summary to the new one", async () => {
    const before = [{ id: "m1", role: "user", text: "first" }];
    const after = [
      ...before,
      { id: "m2", role: "user", text: "sent during the summary" },
      { id: "m3", role: "assistant", text: "a reply" },
    ];
    let reads = 0;
    const texts: string[] = [];
    const { ports } = fakePorts({
      readThread: async () => ({ ...thread, messages: reads++ === 0 ? before : after }),
      ask: async (commanderId, text) => {
        texts.push(`${commanderId}:${text}`);
        return commanderId === "old" ? "the summary" : "ack";
      },
    });
    await makeCommanderRecommandHandler(ports)("old");
    const catchUp = texts.filter((text) => text.startsWith("new:") && text.includes("re-command-catch-up"));
    expect(catchUp).toHaveLength(1);
    expect(catchUp[0]).toContain("sent during the summary");
    expect(catchUp[0]).not.toContain("a reply");
  });

  it("refuses a thread that is not an active Commander, before asking anything", async () => {
    const { ports, calls } = fakePorts({ isActive: async () => false });
    const { events, stop } = collectEvents();
    try {
      await expect(makeCommanderRecommandHandler(ports)("old")).rejects.toMatchObject({
        _tag: "CommanderError",
        reason: "not-found",
      });
      expect(calls).toEqual([]);
      expect(events.map((event) => event.status)).toEqual(["running", "failed"]);
    } finally {
      stop();
    }
  });

  it("does not create a thread or hand over when the summary is empty", async () => {
    const { ports, calls } = fakePorts({ ask: async () => "   " });
    await expect(makeCommanderRecommandHandler(ports)("old")).rejects.toMatchObject({
      _tag: "CommanderError",
    });
    expect(calls).toEqual([]);
  });

  it("leaves the old Commander in place when the handover turn fails", async () => {
    const { ports, calls } = fakePorts({
      ask: async (commanderId) => {
        if (commanderId === "new") throw new Error("turn failed");
        return "summary";
      },
    });
    const { events, stop } = collectEvents();
    try {
      await expect(makeCommanderRecommandHandler(ports)("old")).rejects.toThrow("turn failed");
      expect(calls).not.toContain("handOver:old->new");
      expect(calls).not.toContain("moveTriggers:old->new");
      expect(events.at(-1)).toMatchObject({ status: "failed", commanderId: "old" });
    } finally {
      stop();
    }
  });

  it("undoes the hand-over when the trigger move fails, so the old Commander stays active", async () => {
    const { ports, calls } = fakePorts({
      moveTriggers: async () => {
        throw new Error("trigger file write failed");
      },
    });
    await expect(makeCommanderRecommandHandler(ports)("old")).rejects.toThrow("trigger file write failed");
    expect(calls).toContain("handOver:old->new");
    expect(calls.at(-1)).toBe("undoHandOver:old->new");
  });

  it("refuses a second request for a Commander that is already being re-commanded", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { ports } = fakePorts({
      ask: async () => {
        await gate;
        return "summary";
      },
    });
    const handler = makeCommanderRecommandHandler(ports);
    const first = handler("old");
    await expect(handler("old")).rejects.toMatchObject({ reason: "invalid-input" });
    release();
    await expect(first).resolves.toEqual({ threadId: "old", newThreadId: "new" });
  });
});
