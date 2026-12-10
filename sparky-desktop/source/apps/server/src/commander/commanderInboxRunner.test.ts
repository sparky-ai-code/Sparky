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

    runner.handleOrchestrationEvent(assistantMessage("c", "r1"));
    await p1;
    await tick();
    expect(started).toEqual(["m1", "m2"]);

    runner.handleOrchestrationEvent(assistantMessage("c", "r2"));
    await p2;

    const statuses = logs.filter((l) => l.messageId === "m1").map((l) => l.status);
    expect(statuses).toEqual(["queued", "handling", "done"]);
  });

  it("marks a failed start as failed and keeps the queue moving", async () => {
    const { runner, started, logs } = harness({ failStartFor: "m1" });
    const p1 = runner.send("c", msg("m1"));
    const p2 = runner.send("c", msg("m2"));
    await expect(p1).rejects.toThrow();
    await tick();
    expect(started).toEqual(["m2"]);
    runner.handleOrchestrationEvent(assistantMessage("c", "r2"));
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

    runner.handleOrchestrationEvent(assistantMessage("c", "r2"));
    await p2;
  });
});
