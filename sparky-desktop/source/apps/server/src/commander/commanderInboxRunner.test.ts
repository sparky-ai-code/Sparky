// @effect-diagnostics globalTimers:off - The test waits one macrotask for the promise-based inbox queue.
import { describe, expect, it } from "vite-plus/test";

import type { OrchestrationEvent } from "@sparky/contracts";

import { makeCommanderInboxRunner, type CommanderInboxMessage } from "./commanderInboxRunner.ts";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function assistantMessage(threadId: string, messageId: string, turnId: string | null = null) {
  return {
    type: "thread.message-sent",
    payload: { threadId, messageId, role: "assistant", text: "done", streaming: false, turnId },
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

  it("ends a turn whose session was interrupted, so the queue moves on without waiting for the timeout", async () => {
    const { runner, started } = harness();
    const p1 = runner.send("c", msg("m1"));
    const p2 = runner.send("c", msg("m2"));
    await tick();
    expect(started).toEqual(["m1"]);

    runner.handleOrchestrationEvent({
      type: "thread.session-set",
      payload: { threadId: "c", session: { threadId: "c", status: "interrupted", activeTurnId: null, lastError: null } },
    } as unknown as OrchestrationEvent);
    await expect(p1).rejects.toThrow("interrupted");
    await tick();
    expect(started).toEqual(["m1", "m2"]);

    runner.handleOrchestrationEvent(sessionSet("c", "running", "t2"));
    runner.handleOrchestrationEvent(sessionSet("c", "ready", null));
    await p2;
  });

  it("ends a turn that finishes with no assistant text when its session goes ready", async () => {
    const { runner, started } = harness();
    const p1 = runner.send("c", msg("m1"));
    await tick();
    runner.handleOrchestrationEvent(sessionSet("c", "running", "t1"));
    runner.handleOrchestrationEvent(sessionSet("c", "ready", null));
    await p1;
    expect(started).toEqual(["m1"]);
  });

  it("ignores an idle session that never ran a turn, so it cannot end the wait", async () => {
    const { runner } = harness();
    let settled = false;
    const p1 = runner.send("c", msg("m1")).then(() => {
      settled = true;
    });
    await tick();
    runner.handleOrchestrationEvent(sessionSet("c", "ready", null));
    await tick();
    expect(settled).toBe(false);
    runner.handleOrchestrationEvent(sessionSet("c", "running", "t1"));
    runner.handleOrchestrationEvent(sessionSet("c", "ready", null));
    await p1;
  });

  it("does not let a late completion from an interrupted turn end the next message's wait", async () => {
    const { runner, started } = harness();
    const p1 = runner.send("c", msg("m1"));
    const p2 = runner.send("c", msg("m2"));
    await tick();
    runner.handleOrchestrationEvent(sessionSet("c", "running", "t1"));
    runner.handleOrchestrationEvent(sessionSet("c", "interrupted", null));
    await expect(p1).rejects.toThrow("interrupted");
    await tick();
    expect(started).toEqual(["m1", "m2"]);

    // The interrupted turn's message is finalized after the interrupt, and it still carries t1.
    runner.handleOrchestrationEvent(assistantMessage("c", "late", "t1"));
    let settled = false;
    void p2.then(() => {
      settled = true;
    });
    await tick();
    expect(settled).toBe(false);

    runner.handleOrchestrationEvent(sessionSet("c", "running", "t2"));
    runner.handleOrchestrationEvent(sessionSet("c", "ready", null));
    await p2;
  });
});

describe("commander inbox runner wake-ups", () => {
  it("skips a queued wake-up whose messages were read by the turn ahead of it", async () => {
    const { runner, started } = harness();
    const p1 = runner.send("c", msg("m1"));
    let unread = true;
    const wake = runner.send("c", { ...msg("w1"), wake: { stillNeeded: async () => unread } });
    await tick();
    expect(started).toEqual(["m1"]);

    // The turn ahead reads the inbox while it runs, so nothing is unread when the wake reaches the front.
    unread = false;
    runner.handleOrchestrationEvent(turnRunning("c"));
    runner.handleOrchestrationEvent(turnEnded("c"));
    await p1;
    await wake;
    expect(started).toEqual(["m1"]);
  });

  it("waits for a running turn to end before it starts, then ignores a stray end of the earlier turn", async () => {
    const { runner, started } = harness();
    // An earlier turn is still running when the wake is queued. The wake must not start on top of it.
    runner.handleOrchestrationEvent(turnRunning("c"));
    const wake = runner.send("c", { ...msg("w1"), wake: { stillNeeded: async () => true } });
    await tick();
    expect(started).toEqual([]);

    // The earlier turn ends, and the wake starts its own turn.
    runner.handleOrchestrationEvent(turnEnded("c"));
    await tick();
    expect(started).toEqual(["w1"]);

    // An end with no running state before it does not finish the wake's own turn.
    let done = false;
    void wake.then(() => (done = true));
    runner.handleOrchestrationEvent(turnEnded("c"));
    await tick();
    expect(done).toBe(false);

    runner.handleOrchestrationEvent(turnRunning("c"));
    runner.handleOrchestrationEvent(turnEnded("c"));
    await wake;
    expect(done).toBe(true);
  });

  it("starts no wake-up when the running turn read the messages it was for", async () => {
    const { runner, started } = harness();
    runner.handleOrchestrationEvent(turnRunning("c"));
    let unread = true;
    const wake = runner.send("c", { ...msg("w1"), wake: { stillNeeded: async () => unread } });
    await tick();

    // The running turn's sparky_inbox_check clears the inbox, then the turn ends.
    unread = false;
    runner.handleOrchestrationEvent(turnEnded("c"));
    await wake;
    // No turn is dispatched, so the chat gets no "continued working" divider for it.
    expect(started).toEqual([]);
  });
});

function sessionSet(threadId: string, status: string, activeTurnId: string | null) {
  return {
    type: "thread.session-set",
    payload: { threadId, session: { threadId, status, activeTurnId, lastError: null } },
  } as unknown as OrchestrationEvent;
}
