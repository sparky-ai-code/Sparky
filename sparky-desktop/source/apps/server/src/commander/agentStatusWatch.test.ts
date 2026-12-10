import type { OrchestrationEvent } from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";

import { makeAgentStatusReporter, makeCommanderWakeGate } from "./agentStatusWatch.ts";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const session = (threadId: string, status: string, lastError: string | null = null) =>
  ({
    type: "thread.session-set",
    payload: { threadId, session: { threadId, status, activeTurnId: null, lastError } },
  }) as unknown as OrchestrationEvent;

const activity = (threadId: string, kind: string) =>
  ({
    type: "thread.activity-appended",
    payload: { threadId, activity: { kind, summary: "", tone: "info", turnId: null } },
  }) as unknown as OrchestrationEvent;

describe("makeCommanderWakeGate", () => {
  it("collapses repeated wake requests while the Commander is busy into one start", async () => {
    const started: string[] = [];
    const gate = makeCommanderWakeGate({ start: async (id) => void started.push(id) });
    gate.observeEvent(session("cmd", "running"));
    gate.requestWake("cmd");
    gate.requestWake("cmd");
    gate.requestWake("cmd");
    await flush();
    expect(started).toEqual([]);
    expect(gate.isRunning("cmd")).toBe(true);

    gate.observeEvent(session("cmd", "ready"));
    await flush();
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
    await flush();
    gate.requestWake("cmd");
    await flush();
    expect(started).toHaveLength(1);

    finish();
    await flush();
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
    await flush();
    gate.requestWake("cmd");
    await flush();
    expect(errors).toHaveLength(1);
    expect(started).toHaveLength(2);
  });
});

describe("makeAgentStatusReporter", () => {
  const owners: Record<string, string | null> = { "bg-1": "cmd" };
  const makeReporter = () => {
    const reports: Array<{ commanderId: string; threadId: string; text: string }> = [];
    const reporter = makeAgentStatusReporter({
      ownerOf: async (threadId) => owners[threadId] ?? null,
      enqueue: async (report) => void reports.push(report),
    });
    return { reporter, reports };
  };

  it("reports a failure once when the session enters error", async () => {
    const { reporter, reports } = makeReporter();
    await reporter.handleOrchestrationEvent(session("bg-1", "error", "boom"));
    await reporter.handleOrchestrationEvent(session("bg-1", "error", "boom"));
    expect(reports).toEqual([{ commanderId: "cmd", threadId: "bg-1", text: "Thread bg-1 failed: boom" }]);
  });

  it("reports a block once until approval resolves", async () => {
    const { reporter, reports } = makeReporter();
    await reporter.handleOrchestrationEvent(activity("bg-1", "approval.requested"));
    await reporter.handleOrchestrationEvent(activity("bg-1", "approval.requested"));
    expect(reports).toHaveLength(1);
    expect(reports[0]?.text).toBe("Thread bg-1 is blocked and waiting for approval.");

    await reporter.handleOrchestrationEvent(activity("bg-1", "approval.resolved"));
    await reporter.handleOrchestrationEvent(activity("bg-1", "user-input.requested"));
    expect(reports).toHaveLength(2);
    expect(reports[1]?.text).toBe("Thread bg-1 is blocked and waiting for input.");
  });

  it("ignores threads with no Commander owner", async () => {
    const { reporter, reports } = makeReporter();
    await reporter.handleOrchestrationEvent(session("loner", "error", "boom"));
    await reporter.handleOrchestrationEvent(activity("loner", "approval.requested"));
    expect(reports).toEqual([]);
  });
});
