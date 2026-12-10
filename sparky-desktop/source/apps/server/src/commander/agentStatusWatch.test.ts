import { describe, expect, it } from "vite-plus/test";
import type { OrchestrationEvent } from "@sparky/contracts";

import {
  MAX_STATUS_CHECKS,
  STATUS_CHECK_INTERVAL_MS,
  createAgentStatusWatch,
  outcomeFromSnapshot,
  watchSignalFromEvent,
  type AgentOutcome,
  type AgentSnapshot,
} from "./agentStatusWatch.ts";
import type { TimerPort } from "./memorySchedule.ts";

const base = { eventId: "e", aggregateKind: "thread", aggregateId: "bg-1", sequence: 1, occurredAt: "2026-12-10T00:00:00.000Z", metadata: {} };

const userMessage = (threadId = "bg-1"): OrchestrationEvent =>
  ({
    ...base,
    type: "thread.message-sent",
    payload: { threadId, messageId: "m1", role: "user", text: "go", turnId: null, streaming: false, createdAt: base.occurredAt, updatedAt: base.occurredAt },
  }) as unknown as OrchestrationEvent;

const assistantMessage = (text: string, streaming = false): OrchestrationEvent =>
  ({
    ...base,
    type: "thread.message-sent",
    payload: { threadId: "bg-1", messageId: "m2", role: "assistant", text, turnId: null, streaming, createdAt: base.occurredAt, updatedAt: base.occurredAt },
  }) as unknown as OrchestrationEvent;

const sessionSet = (status: string, lastError: string | null = null): OrchestrationEvent =>
  ({
    ...base,
    type: "thread.session-set",
    payload: {
      threadId: "bg-1",
      session: { threadId: "bg-1", status, providerName: null, runtimeMode: "full-access", activeTurnId: null, lastError, updatedAt: base.occurredAt },
    },
  }) as unknown as OrchestrationEvent;

const activity = (kind: string): OrchestrationEvent =>
  ({
    ...base,
    type: "thread.activity-appended",
    payload: { threadId: "bg-1", activity: { id: "a", tone: "approval", kind, summary: "", payload: {}, turnId: null, createdAt: base.occurredAt } },
  }) as unknown as OrchestrationEvent;

function fakeTimers() {
  const pending = new Map<number, { fn: () => void; ms: number }>();
  let next = 1;
  const timers: TimerPort = {
    set: (fn, ms) => {
      const id = next++;
      pending.set(id, { fn, ms });
      return id;
    },
    clear: (handle) => {
      pending.delete(handle as number);
    },
  };
  const fire = () => {
    const entries = [...pending.entries()];
    pending.clear();
    for (const [, entry] of entries) entry.fn();
  };
  return { timers, pending, fire };
}

function harness(snapshot: AgentSnapshot | null = { sessionStatus: "running", lastError: null }) {
  const clock = fakeTimers();
  const reports: Array<{ commanderId: string; threadId: string; outcome: AgentOutcome }> = [];
  const watch = createAgentStatusWatch({
    ownerOf: async (threadId) => (threadId === "bg-1" ? "cmd-1" : null),
    readAgent: async () => snapshot,
    report: async (input) => {
      reports.push(input);
    },
    timers: clock.timers,
  });
  return { watch, clock, reports };
}

// Lets queued promise callbacks run, without a timer.
const flush = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

describe("watchSignalFromEvent", () => {
  it("treats a user-role message as a start", () => {
    expect(watchSignalFromEvent(userMessage())?.signal).toEqual({ kind: "start" });
  });

  it("treats a completed assistant reply as finished and ignores streaming ones", () => {
    expect(watchSignalFromEvent(assistantMessage("done"))?.signal).toEqual({
      kind: "outcome",
      outcome: { kind: "finished", output: "done" },
    });
    expect(watchSignalFromEvent(assistantMessage("partial", true))).toBeNull();
  });

  it("maps error and stopped sessions to failed", () => {
    expect(watchSignalFromEvent(sessionSet("error", "boom"))?.signal).toEqual({
      kind: "outcome",
      outcome: { kind: "failed", reason: "boom" },
    });
    expect(watchSignalFromEvent(sessionSet("running"))).toBeNull();
  });

  it("maps approval and user-input requests to blocked", () => {
    expect(watchSignalFromEvent(activity("approval.requested"))?.signal).toMatchObject({
      outcome: { kind: "blocked" },
    });
    expect(watchSignalFromEvent(activity("user-input.requested"))?.signal).toMatchObject({
      outcome: { kind: "blocked" },
    });
    expect(watchSignalFromEvent(activity("tool.started"))).toBeNull();
  });
});

describe("outcomeFromSnapshot", () => {
  it("keeps watching a running agent before the check limit", () => {
    expect(outcomeFromSnapshot({ sessionStatus: "running", lastError: null }, 1)).toBeNull();
  });

  it("fails a stopped or errored session", () => {
    expect(outcomeFromSnapshot({ sessionStatus: "error", lastError: "bad" }, 1)).toEqual({ kind: "failed", reason: "bad" });
    expect(outcomeFromSnapshot({ sessionStatus: "stopped", lastError: null }, 1)).toMatchObject({ kind: "failed" });
  });

  it("fails an agent that is still running at the check limit", () => {
    expect(outcomeFromSnapshot({ sessionStatus: "running", lastError: null }, MAX_STATUS_CHECKS)).toMatchObject({
      kind: "failed",
    });
  });
});

describe("createAgentStatusWatch", () => {
  it("watches a started background thread and reports its finish", async () => {
    const { watch, clock, reports } = harness();
    await watch.handleOrchestrationEvent(userMessage());
    expect(watch.isWatching("bg-1")).toBe(true);
    expect(clock.pending.size).toBe(1);
    expect([...clock.pending.values()][0]?.ms).toBe(STATUS_CHECK_INTERVAL_MS);

    await watch.handleOrchestrationEvent(assistantMessage("all done"));
    expect(reports).toEqual([{ commanderId: "cmd-1", threadId: "bg-1", outcome: { kind: "finished", output: "all done" } }]);
    expect(watch.isWatching("bg-1")).toBe(false);
    expect(clock.pending.size).toBe(0);
  });

  it("ignores threads that no Commander owns", async () => {
    const { watch, clock } = harness();
    await watch.handleOrchestrationEvent(userMessage("other-thread"));
    expect(watch.isWatching("other-thread")).toBe(false);
    expect(clock.pending.size).toBe(0);
  });

  it("reports a blocked agent and stops polling it while it waits", async () => {
    const { watch, clock, reports } = harness();
    await watch.handleOrchestrationEvent(userMessage());
    await watch.handleOrchestrationEvent(activity("approval.requested"));
    expect(reports[0]?.outcome.kind).toBe("blocked");
    expect(watch.isWatching("bg-1")).toBe(true);
    expect(clock.pending.size).toBe(0);
  });

  it("reports a failure from an errored session and ends the watch", async () => {
    const { watch, reports } = harness();
    await watch.handleOrchestrationEvent(userMessage());
    await watch.handleOrchestrationEvent(sessionSet("error", "crashed"));
    expect(reports).toEqual([{ commanderId: "cmd-1", threadId: "bg-1", outcome: { kind: "failed", reason: "crashed" } }]);
    expect(watch.isWatching("bg-1")).toBe(false);
  });

  it("runs a status check on the interval and reschedules while the agent runs", async () => {
    const { watch, clock, reports } = harness({ sessionStatus: "running", lastError: null });
    await watch.handleOrchestrationEvent(userMessage());
    clock.fire();
    await flush();
    expect(reports).toEqual([]);
    expect(watch.isWatching("bg-1")).toBe(true);
    expect(clock.pending.size).toBe(1);
  });

  it("reports a failure found by a status check when the session has stopped", async () => {
    const { watch, clock, reports } = harness({ sessionStatus: "error", lastError: "lost connection" });
    await watch.handleOrchestrationEvent(userMessage());
    clock.fire();
    await flush();
    expect(reports[0]?.outcome).toEqual({ kind: "failed", reason: "lost connection" });
    expect(watch.isWatching("bg-1")).toBe(false);
  });

  it("ends the watch when the thread no longer exists", async () => {
    const { watch, clock, reports } = harness(null);
    await watch.handleOrchestrationEvent(userMessage());
    clock.fire();
    await flush();
    expect(reports).toEqual([]);
    expect(watch.isWatching("bg-1")).toBe(false);
  });
});
