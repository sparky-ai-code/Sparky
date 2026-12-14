// @effect-diagnostics globalTimers:off - The test waits one macrotask for the promise-based status watch queue.
import { describe, expect, it } from "vite-plus/test";
import type { OrchestrationEvent } from "@sparky/contracts";

import {
  MAX_READ_RETRIES,
  UNKNOWN_AFTER_MS,
  STATUS_CHECK_INTERVAL_MS,
  agentOutcomeInboxText,
  createAgentStatusWatch,
  makeCommanderWakeGate,
  outcomeFromSnapshot,
  watchSignalFromEvent,
  type AgentContact,
  type AgentOutcome,
  type AgentSnapshot,
  type AgentStatusWatchDeps,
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

const turnRunning = (turnId: string): OrchestrationEvent =>
  ({
    ...base,
    type: "thread.session-set",
    payload: {
      threadId: "bg-1",
      session: { threadId: "bg-1", status: "running", providerName: null, runtimeMode: "full-access", activeTurnId: turnId, lastError: null, updatedAt: base.occurredAt },
    },
  }) as unknown as OrchestrationEvent;

function fakeTimers() {
  const pending = new Map<number, { fn: () => void; ms: number }>();
  let next = 1;
  let time = 0;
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
    time += entries[0]?.[1].ms ?? 0;
    pending.clear();
    for (const [, entry] of entries) entry.fn();
  };
  return { timers, pending, fire, nowMs: () => time };
}

function harness(
  snapshot: AgentSnapshot | null = { sessionStatus: "running", lastError: null },
  overrides: Partial<Pick<AgentStatusWatchDeps, "readAgent" | "report" | "onError">> = {},
) {
  const clock = fakeTimers();
  const reports: Array<{ commanderId: string; threadId: string; outcome: AgentOutcome | AgentContact }> = [];
  const watch = createAgentStatusWatch({
    ownerOf: async (threadId) => (threadId === "bg-1" ? "cmd-1" : null),
    readAgent: overrides.readAgent ?? (async () => snapshot),
    report:
      overrides.report ??
      (async (input) => {
        reports.push(input);
      }),
    timers: clock.timers,
    nowMs: clock.nowMs,
    ...(overrides.onError ? { onError: overrides.onError } : {}),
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

  it("treats a completed assistant reply as a reply and a streamed chunk as a delta", () => {
    expect(watchSignalFromEvent(assistantMessage("done"))?.signal).toEqual({
      kind: "reply",
      messageId: "m2",
      text: "done",
    });
    expect(watchSignalFromEvent(assistantMessage("partial", true))?.signal).toEqual({
      kind: "delta",
      messageId: "m2",
      text: "partial",
    });
  });

  it("treats an idle session with no active turn as idle", () => {
    expect(watchSignalFromEvent(sessionSet("ready"))?.signal).toEqual({ kind: "idle" });
  });

  it("maps approval and answer resolutions to resume", () => {
    expect(watchSignalFromEvent(activity("approval.resolved"))?.signal).toEqual({ kind: "resume" });
    expect(watchSignalFromEvent(activity("user-input.resolved"))?.signal).toEqual({ kind: "resume" });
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
    expect(watchSignalFromEvent(activity("tool.started"))?.signal).toEqual({ kind: "progress" });
    expect(watchSignalFromEvent(activity("unrelated"))).toBeNull();
  });
});

describe("outcomeFromSnapshot", () => {
  it("does not infer an outcome from a running session", () => {
    expect(outcomeFromSnapshot({ sessionStatus: "running", lastError: null })).toBeNull();
  });

  it("fails a stopped or errored session", () => {
    expect(outcomeFromSnapshot({ sessionStatus: "error", lastError: "bad" })).toEqual({ kind: "failed", reason: "bad" });
    expect(outcomeFromSnapshot({ sessionStatus: "stopped", lastError: null })).toMatchObject({ kind: "failed" });
  });

  it("distinguishes an absent session from a confirmed crash", () => {
    expect(outcomeFromSnapshot({ sessionStatus: null, lastError: "transport failure" })).toBeNull();
  });
});

describe("createAgentStatusWatch", () => {
  it("watches a started background thread and reports its finish", async () => {
    const { watch, clock, reports } = harness();
    await watch.handleOrchestrationEvent(userMessage());
    expect(watch.isWatching("bg-1")).toBe(true);
    expect(clock.pending.size).toBe(1);
    expect([...clock.pending.values()][0]?.ms).toBe(STATUS_CHECK_INTERVAL_MS);

    // A reply alone does not end the turn; the session going idle does.
    await watch.handleOrchestrationEvent(assistantMessage("all done"));
    expect(reports).toEqual([]);
    expect(watch.isWatching("bg-1")).toBe(true);

    await watch.handleOrchestrationEvent(sessionSet("ready"));
    expect(reports).toEqual([{ commanderId: "cmd-1", threadId: "bg-1", outcome: { kind: "finished", output: "all done" } }]);
    expect(watch.isWatching("bg-1")).toBe(false);
    expect(clock.pending.size).toBe(0);
  });

  it("does not finish a turn on an intermediate reply followed by an approval request", async () => {
    const { watch, reports } = harness();
    await watch.handleOrchestrationEvent(userMessage());
    await watch.handleOrchestrationEvent(assistantMessage("let me check"));
    await watch.handleOrchestrationEvent(activity("approval.requested"));
    await watch.handleOrchestrationEvent(activity("approval.resolved"));
    await watch.handleOrchestrationEvent(assistantMessage("all done"));
    await watch.handleOrchestrationEvent(sessionSet("ready"));
    expect(reports.map((report) => report.outcome)).toEqual([
      { kind: "blocked", reason: "It is waiting for your approval." },
      { kind: "finished", output: "all done" },
    ]);
    expect(watch.isWatching("bg-1")).toBe(false);
  });

  it("reports the streamed text when the completion marker is empty", async () => {
    const { watch, reports } = harness();
    await watch.handleOrchestrationEvent(userMessage());
    await watch.handleOrchestrationEvent(assistantMessage("Hel", true));
    await watch.handleOrchestrationEvent(assistantMessage("lo", true));
    // The completion marker carries no text when the answer was streamed.
    await watch.handleOrchestrationEvent(assistantMessage("", false));
    await watch.handleOrchestrationEvent(sessionSet("ready"));
    expect(reports).toEqual([{ commanderId: "cmd-1", threadId: "bg-1", outcome: { kind: "finished", output: "Hello" } }]);
  });

  it("watches 90 minutes of streamed progress and delivers exactly one finish", async () => {
    const { watch, clock, reports } = harness();
    await watch.handleOrchestrationEvent(userMessage());
    await watch.handleOrchestrationEvent(turnRunning("t1"));
    for (let round = 0; round < 18; round += 1) {
      clock.fire();
      await flush();
      await watch.handleOrchestrationEvent(assistantMessage("x", true));
    }
    expect(clock.nowMs()).toBe(90 * 60_000);
    expect(reports).toEqual([]);
    await watch.handleOrchestrationEvent(assistantMessage(""));
    await watch.handleOrchestrationEvent(sessionSet("ready"));
    await watch.handleOrchestrationEvent(sessionSet("idle"));
    expect(reports.map((r) => r.outcome)).toEqual([{ kind: "finished", output: "x".repeat(18) }]);
    expect(clock.pending.size).toBe(0);
  });

  it("reports unknown once after two quiet intervals and accepts fresh tool progress", async () => {
    const { watch, clock, reports } = harness();
    await watch.handleOrchestrationEvent(userMessage());
    await watch.handleOrchestrationEvent(turnRunning("t1"));
    clock.fire();
    await flush();
    expect(reports).toEqual([]);
    // Re-reading the same running session does not confirm progress.
    await watch.handleOrchestrationEvent(turnRunning("t1"));
    clock.fire();
    await flush();
    expect(clock.nowMs()).toBe(UNKNOWN_AFTER_MS);
    for (let i = 0; i < 12; i += 1) {
      clock.fire();
      await flush();
    }
    expect(reports.map((r) => r.outcome.kind)).toEqual(["unknown"]);
    expect(watch.isWatching("bg-1")).toBe(true);
    await watch.handleOrchestrationEvent(activity("tool.completed"));
    await watch.handleOrchestrationEvent(activity("tool.updated"));
    clock.fire();
    await flush();
    expect(reports.map((r) => r.outcome.kind)).toEqual(["unknown", "resumed"]);
    await watch.handleOrchestrationEvent(sessionSet("error", "crashed"));
    expect(reports.at(-1)?.outcome).toEqual({ kind: "failed", reason: "crashed" });
    expect(clock.pending.size).toBe(0);
  });

  it("does not let a hung read freeze contact reporting or multiply pending reads", async () => {
    let reads = 0;
    const { watch, clock, reports } = harness(undefined, {
      readAgent: () => {
        reads += 1;
        return new Promise(() => {});
      },
    });
    await watch.handleOrchestrationEvent(userMessage());
    for (let i = 0; i < 6; i += 1) {
      clock.fire();
      await flush();
    }
    expect(reads).toBe(1);
    expect(reports.map((r) => r.outcome.kind)).toEqual(["unknown"]);
    await watch.handleOrchestrationEvent(sessionSet("error", "confirmed"));
    expect(reports.at(-1)?.outcome).toEqual({ kind: "failed", reason: "confirmed" });
    expect(clock.pending.size).toBe(0);
  });

  it("does not release a worker on a ready snapshot with an active turn", async () => {
    const { watch, clock, reports } = harness({ sessionStatus: "ready", activeTurnId: "active", lastError: null });
    await watch.handleOrchestrationEvent(userMessage());
    await watch.handleOrchestrationEvent(assistantMessage("checking"));
    clock.fire();
    await flush();
    expect(reports).toEqual([]);
    expect(watch.isWatching("bg-1")).toBe(true);
  });

  it("discards stale terminal reads when the worker makes progress in flight", async () => {
    const read = Promise.withResolvers<AgentSnapshot>();
    const { watch, clock, reports } = harness(undefined, { readAgent: () => read.promise });
    await watch.handleOrchestrationEvent(userMessage());
    await watch.handleOrchestrationEvent(turnRunning("t1"));
    clock.fire();
    await watch.handleOrchestrationEvent(assistantMessage("new activity", true));
    read.resolve({ sessionStatus: "idle", lastError: null });
    await flush();
    expect(reports).toEqual([]);
    expect(watch.isWatching("bg-1")).toBe(true);
    expect(clock.pending.size).toBe(1);
  });

  it("supersedes a held unknown notice if the agent completes during handover", async () => {
    const { watch, clock, reports } = harness();
    await watch.handleOrchestrationEvent(userMessage());
    watch.beginTransfer("cmd-1");
    clock.fire();
    await flush();
    clock.fire();
    await flush();
    await watch.handleOrchestrationEvent(assistantMessage("done"));
    await watch.handleOrchestrationEvent(sessionSet("idle"));
    expect(reports).toEqual([]);
    watch.endTransfer("cmd-1", "cmd-2");
    await flush();
    expect(reports).toEqual([{ commanderId: "cmd-2", threadId: "bg-1", outcome: { kind: "finished", output: "done" } }]);
  });

  it("does not report a finish for an idle session that has not replied", async () => {
    const { watch, reports } = harness();
    await watch.handleOrchestrationEvent(userMessage());
    await watch.handleOrchestrationEvent(sessionSet("ready"));
    expect(reports).toEqual([]);
    expect(watch.isWatching("bg-1")).toBe(true);
  });

  it("reports a finish when a turn ends with no assistant text", async () => {
    const { watch, reports } = harness();
    await watch.handleOrchestrationEvent(userMessage());
    // The session that runs the turn reports its active turn, then goes idle with no reply.
    await watch.handleOrchestrationEvent(turnRunning("t1"));
    await watch.handleOrchestrationEvent(sessionSet("ready"));
    expect(reports).toEqual([{ commanderId: "cmd-1", threadId: "bg-1", outcome: { kind: "finished", output: "" } }]);
    expect(watch.isWatching("bg-1")).toBe(false);
  });

  it("resumes polling once a blocking approval is resolved", async () => {
    const { watch, clock, reports } = harness();
    await watch.handleOrchestrationEvent(userMessage());
    await watch.handleOrchestrationEvent(activity("approval.requested"));
    expect(clock.pending.size).toBe(0);
    await watch.handleOrchestrationEvent(activity("approval.resolved"));
    expect(clock.pending.size).toBe(1);
    expect(watch.isWatching("bg-1")).toBe(true);
    expect(reports.map((report) => report.outcome.kind)).toEqual(["blocked"]);
  });

  it("drops a status read that resolves after the agent blocks", async () => {
    let release: (snapshot: AgentSnapshot) => void = () => undefined;
    const { watch, clock, reports } = harness(undefined, {
      readAgent: () =>
        new Promise<AgentSnapshot>((resolve) => {
          release = resolve;
        }),
    });
    await watch.handleOrchestrationEvent(userMessage());
    clock.fire();
    await watch.handleOrchestrationEvent(activity("approval.requested"));
    release({ sessionStatus: "running", lastError: null });
    await flush();
    expect(reports.map((report) => report.outcome.kind)).toEqual(["blocked"]);
    expect(clock.pending.size).toBe(0);
  });

  it("drops a status read that resolves after the watch restarts", async () => {
    let release: (snapshot: AgentSnapshot) => void = () => undefined;
    const { watch, clock, reports } = harness(undefined, {
      readAgent: () =>
        new Promise<AgentSnapshot>((resolve) => {
          release = resolve;
        }),
    });
    await watch.handleOrchestrationEvent(userMessage());
    clock.fire();
    await watch.handleOrchestrationEvent(userMessage());
    release({ sessionStatus: "error", lastError: "old failure" });
    await flush();
    expect(reports).toEqual([]);
    expect(watch.isWatching("bg-1")).toBe(true);
  });

  it("backs off after bounded read retries without failing or replacing the worker", async () => {
    const errors: unknown[] = [];
    let reads = 0;
    const { watch, clock, reports } = harness(undefined, {
      readAgent: async () => {
        reads += 1;
        throw new Error("read failed");
      },
      onError: (cause) => errors.push(cause),
    });
    await watch.handleOrchestrationEvent(userMessage());
    for (let i = 0; i < MAX_READ_RETRIES + 1; i += 1) {
      clock.fire();
      await flush();
    }
    expect(reads).toBe(MAX_READ_RETRIES + 1);
    expect(errors).toHaveLength(MAX_READ_RETRIES + 1);
    expect(reports).toEqual([]);
    expect(clock.nowMs()).toBeLessThan(UNKNOWN_AFTER_MS);
    clock.fire();
    await flush();
    expect(clock.nowMs()).toBe(UNKNOWN_AFTER_MS);
    expect(reports.map((r) => r.outcome.kind)).toEqual(["unknown"]);
    expect(watch.isWatching("bg-1")).toBe(true);
    expect([...clock.pending.values()][0]?.ms).toBe(STATUS_CHECK_INTERVAL_MS);
    await watch.handleOrchestrationEvent(assistantMessage("back online"));
    await watch.handleOrchestrationEvent(sessionSet("ready"));
    expect(reports.at(-1)?.outcome).toEqual({ kind: "finished", output: "back online" });
  });

  it("retries a report that failed to post, then delivers it", async () => {
    let attempts = 0;
    const delivered: Array<AgentOutcome | AgentContact> = [];
    const { watch, clock } = harness(undefined, {
      report: async (input) => {
        attempts += 1;
        if (attempts === 1) throw new Error("chat unavailable");
        delivered.push(input.outcome);
      },
    });
    await watch.handleOrchestrationEvent(userMessage());
    await watch.handleOrchestrationEvent(sessionSet("error", "crashed"));
    expect(attempts).toBe(1);
    expect(clock.pending.size).toBe(1);
    clock.fire();
    await flush();
    expect(delivered).toEqual([{ kind: "failed", reason: "crashed" }]);
    expect(clock.pending.size).toBe(0);
  });

  it("cancelOwner stops the Commander's watch and drops its pending read", async () => {
    let release: (snapshot: AgentSnapshot) => void = () => undefined;
    const { watch, clock, reports } = harness(undefined, {
      readAgent: () =>
        new Promise<AgentSnapshot>((resolve) => {
          release = resolve;
        }),
    });
    await watch.handleOrchestrationEvent(userMessage());
    clock.fire();
    watch.cancelOwner("cmd-1");
    expect(watch.isWatching("bg-1")).toBe(false);
    release({ sessionStatus: "error", lastError: "late" });
    await flush();
    expect(reports).toEqual([]);
    expect(clock.pending.size).toBe(0);
  });

  it("cancelOwner drops a report that is waiting to be retried", async () => {
    let attempts = 0;
    const { watch, clock } = harness(undefined, {
      report: async () => {
        attempts += 1;
        throw new Error("chat unavailable");
      },
    });
    await watch.handleOrchestrationEvent(userMessage());
    await watch.handleOrchestrationEvent(sessionSet("error", "crashed"));
    expect(clock.pending.size).toBe(1);
    watch.cancelOwner("cmd-1");
    expect(clock.pending.size).toBe(0);
    clock.fire();
    await flush();
    expect(attempts).toBe(1);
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

  it("holds a terminal report during a hand-over and posts it to the new owner", async () => {
    const { watch, reports } = harness();
    await watch.handleOrchestrationEvent(userMessage());
    watch.beginTransfer("cmd-1");
    await watch.handleOrchestrationEvent(sessionSet("error", "boom"));
    expect(reports).toEqual([]);
    watch.endTransfer("cmd-1", "cmd-2");
    await flush();
    expect(reports).toEqual([{ commanderId: "cmd-2", threadId: "bg-1", outcome: { kind: "failed", reason: "boom" } }]);
  });

  it("keeps a held report with the old owner when the hand-over rolls back", async () => {
    const { watch, reports } = harness();
    await watch.handleOrchestrationEvent(userMessage());
    watch.beginTransfer("cmd-1");
    await watch.handleOrchestrationEvent(sessionSet("error", "boom"));
    watch.endTransfer("cmd-1", null);
    await flush();
    expect(reports).toEqual([{ commanderId: "cmd-1", threadId: "bg-1", outcome: { kind: "failed", reason: "boom" } }]);
  });

  it("does not post a held report that was cancelled before the hand-over ended", async () => {
    const { watch, reports } = harness();
    await watch.handleOrchestrationEvent(userMessage());
    watch.beginTransfer("cmd-1");
    await watch.handleOrchestrationEvent(sessionSet("error", "boom"));
    watch.cancelOwner("cmd-1");
    watch.endTransfer("cmd-1", "cmd-2");
    await flush();
    expect(reports).toEqual([]);
  });

  it("follows a hand-over that committed while a watch admission was reading its owner", async () => {
    let resolveOwner: (owner: string | null) => void = () => undefined;
    const clock = fakeTimers();
    const reports: Array<{ commanderId: string; threadId: string; outcome: AgentOutcome | AgentContact }> = [];
    const watch = createAgentStatusWatch({
      ownerOf: () =>
        new Promise<string | null>((resolve) => {
          resolveOwner = resolve;
        }),
      readAgent: async () => null,
      report: async (input) => {
        reports.push(input);
      },
      timers: clock.timers,
    });
    const admission = watch.handleOrchestrationEvent(userMessage());
    watch.beginTransfer("cmd-1");
    watch.endTransfer("cmd-1", "cmd-2");
    resolveOwner("cmd-1");
    await admission;
    expect(watch.isWatching("bg-1")).toBe(true);
    await watch.handleOrchestrationEvent(sessionSet("error", "boom"));
    expect(reports).toEqual([{ commanderId: "cmd-2", threadId: "bg-1", outcome: { kind: "failed", reason: "boom" } }]);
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

/** Lets every queued promise and timer callback run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const session = (threadId: string, status: string) =>
  ({
    type: "thread.session-set",
    payload: { threadId, session: { threadId, status, activeTurnId: null, lastError: null } },
  }) as unknown as OrchestrationEvent;

describe("makeCommanderWakeGate", () => {
  it("collapses repeated wake requests while the Commander is busy into one start", async () => {
    const started: string[] = [];
    const gate = makeCommanderWakeGate({ start: async (id) => void started.push(id) });
    gate.observeEvent(session("cmd", "running"));
    gate.requestWake("cmd");
    gate.requestWake("cmd");
    gate.requestWake("cmd");
    await settle();
    expect(started).toEqual([]);
    expect(gate.isRunning("cmd")).toBe(true);

    gate.observeEvent(session("cmd", "ready"));
    await settle();
    expect(started).toEqual(["cmd"]);
  });

  it("holds the next wake until the started turn settles", async () => {
    let finish: () => void = () => undefined;
    const started: string[] = [];
    const gate = makeCommanderWakeGate({
      start: (id) => {
        started.push(id);
        return new Promise<void>((resolve) => {
          finish = resolve;
        });
      },
    });
    gate.requestWake("cmd");
    await settle();
    gate.requestWake("cmd");
    await settle();
    expect(started).toHaveLength(1);

    finish();
    await settle();
    expect(started).toHaveLength(2);
  });

  it("reports a start failure to onError and keeps draining", async () => {
    const errors: unknown[] = [];
    const started: string[] = [];
    const gate = makeCommanderWakeGate({
      start: async (id) => {
        started.push(id);
        if (started.length === 1) throw new Error("dispatch failed");
      },
      onError: (_id, cause) => errors.push(cause),
    });
    gate.requestWake("cmd");
    await settle();
    gate.requestWake("cmd");
    await settle();
    expect(errors).toHaveLength(1);
    expect(started).toHaveLength(2);
  });
});


describe("makeCommanderWakeGate cancel", () => {
  it("drops a wake cancelled before its start has run", async () => {
    const started: string[] = [];
    const gate = makeCommanderWakeGate({ start: async (id) => void started.push(id) });
    gate.requestWake("cmd");
    gate.cancelWake("cmd");
    await settle();
    expect(started).toEqual([]);
  });

  it("drops a queued wake, so it never starts after the running turn ends", async () => {
    const started: string[] = [];
    const gate = makeCommanderWakeGate({ start: async (id) => void started.push(id) });
    gate.observeEvent(session("cmd", "running"));
    gate.requestWake("cmd");
    gate.cancelWake("cmd");
    gate.observeEvent(session("cmd", "ready"));
    await settle();
    expect(started).toEqual([]);
  });
});

describe("agentOutcomeInboxText", () => {
  it("carries a finished agent's reply", () => {
    expect(agentOutcomeInboxText({ threadId: "bg-1", outcome: { kind: "finished", output: "done" } })).toBe(
      "Thread bg-1 finished:\ndone",
    );
  });

  it("says a finished agent with no reply finished", () => {
    expect(agentOutcomeInboxText({ threadId: "bg-1", outcome: { kind: "finished", output: "" } })).toBe(
      "Thread bg-1 finished.",
    );
  });

  it("cuts a long reply and marks the cut", () => {
    const text = agentOutcomeInboxText({
      threadId: "bg-1",
      outcome: { kind: "finished", output: "x".repeat(5_000) },
    });
    expect(text).toBe(`Thread bg-1 finished:\n${"x".repeat(4_000)}... (truncated)`);
  });

  it("names a blocked or failed agent and its reason", () => {
    expect(agentOutcomeInboxText({ threadId: "bg-1", outcome: { kind: "blocked", reason: "It is waiting for your approval." } })).toBe(
      "Thread bg-1 is blocked: It is waiting for your approval.",
    );
    expect(agentOutcomeInboxText({ threadId: "bg-1", outcome: { kind: "failed", reason: "boom" } })).toBe(
      "Thread bg-1 failed: boom",
    );
  });
});
