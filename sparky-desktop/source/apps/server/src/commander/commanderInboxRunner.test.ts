// @effect-diagnostics globalTimers:off - The test waits one macrotask for the promise-based inbox queue.
import { describe, expect, it } from "vite-plus/test";

import type { OrchestrationEvent } from "@sparky/contracts";

import { makeCommanderInboxRunner, type CommanderInboxMessage } from "./commanderInboxRunner.ts";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function assistantMessage(threadId: string, messageId: string) {
  return {
    type: "thread.message-sent",
    payload: { threadId, messageId, role: "assistant", text: "done", streaming: false, turnId: null },
  } as unknown as OrchestrationEvent;
}

// The session reports the turn: running with an active turn id, then idle with none.
function sessionEvent(threadId: string, status: string, activeTurnId: string | null) {
  return {
    type: "thread.session-set",
    payload: { threadId, session: { threadId, status, activeTurnId, lastError: null } },
  } as unknown as OrchestrationEvent;
}
const turnRunning = (threadId: string) => sessionEvent(threadId, "running", "turn-1");
const turnEnded = (threadId: string) => sessionEvent(threadId, "ready", null);

const msg = (id: string): CommanderInboxMessage => ({
  messageId: id,
  source: "background-thread",
  summary: `summary ${id}`,
  text: `text ${id}`,
});

function harness(options: { failStartFor?: string; timeoutNow?: boolean } = {}) {
  const started: string[] = [];
  const logs: Array<{
    commanderId: string;
    messageId?: string | undefined;
    status?: string | undefined;
    note?: string | undefined;
  }> = [];
  const runner = makeCommanderInboxRunner({
    startCommanderTurn: async ({ messageId }) => {
      if (messageId === options.failStartFor) throw new Error("cannot start");
      started.push(messageId);
    },
    appendActivity: async (commanderId, entry) => {
      logs.push({ commanderId, messageId: entry.inboxMessageId, status: entry.inboxStatus, note: entry.note });
    },
    ...(options.timeoutNow
      ? { setTimer: (fn: () => void) => fn(), clearTimer: () => undefined }
      : { setTimer: () => 0, clearTimer: () => undefined }),
  });
  return { runner, started, logs };
}

describe("commander inbox runner", () => {
  it("runs one message at a time, in arrival order, and never cuts one off", async () => {
    const { runner, started, logs } = harness();
    const p1 = runner.send("c", msg("m1"));
    const p2 = runner.send("c", msg("m2"));
    await tick();
    expect(started).toEqual(["m1"]);

    runner.handleOrchestrationEvent(turnRunning("c"));
    runner.handleOrchestrationEvent(turnEnded("c"));
    await p1;
    await tick();
    expect(started).toEqual(["m1", "m2"]);

    runner.handleOrchestrationEvent(turnRunning("c"));
    runner.handleOrchestrationEvent(turnEnded("c"));
    await p2;

    const statuses = logs.filter((l) => l.messageId === "m1").map((l) => l.status);
    expect(statuses).toEqual(["queued", "handling", "done"]);
  });

  it("does not finish a turn on a completed assistant message before the session ends", async () => {
    const { runner, started } = harness();
    const p1 = runner.send("c", msg("m1"));
    await tick();
    expect(started).toEqual(["m1"]);

    runner.handleOrchestrationEvent(turnRunning("c"));
    // A preamble completes before a tool call. The turn is still running.
    runner.handleOrchestrationEvent(assistantMessage("c", "preamble"));
    let done = false;
    p1.then(() => (done = true));
    await tick();
    expect(done).toBe(false);

    runner.handleOrchestrationEvent(turnEnded("c"));
    await p1;
  });

  it("ignores an end that arrives before this turn has run", async () => {
    const { runner, started } = harness();
    const p1 = runner.send("c", msg("m1"));
    await tick();
    expect(started).toEqual(["m1"]);

    // A session end with no running report belongs to an earlier turn.
    runner.handleOrchestrationEvent(turnEnded("c"));
    let done = false;
    p1.then(() => (done = true));
    await tick();
    expect(done).toBe(false);

    runner.handleOrchestrationEvent(turnRunning("c"));
    runner.handleOrchestrationEvent(turnEnded("c"));
    await p1;
  });

  it("marks a failed start as failed and keeps the queue moving", async () => {
    const { runner, started, logs } = harness({ failStartFor: "m1" });
    const p1 = runner.send("c", msg("m1"));
    const p2 = runner.send("c", msg("m2"));
    await expect(p1).rejects.toThrow();
    await tick();
    expect(started).toEqual(["m2"]);
    runner.handleOrchestrationEvent(turnRunning("c"));
    runner.handleOrchestrationEvent(turnEnded("c"));
    await p2;
    expect(logs.find((l) => l.messageId === "m1" && l.status === "failed")).toBeDefined();
  });

  it("fails a turn that never finishes instead of blocking the queue", async () => {
    const { runner, logs } = harness({ timeoutNow: true });
    await expect(runner.send("c", msg("m1"))).rejects.toThrow();
    expect(logs.find((l) => l.messageId === "m1" && l.status === "failed")).toBeDefined();
  });
});
