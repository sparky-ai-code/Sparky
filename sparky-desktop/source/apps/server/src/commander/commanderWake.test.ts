// @effect-diagnostics nodeBuiltinImport:off globalTimers:off - The test waits one macrotask for the promise-based wake queue.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import type { ModelSelection, OrchestrationCommand, OrchestrationEvent } from "@sparky/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { makeCommanderAutomation } from "./commanderAutomation.ts";
import { makeStartCommanderTurn } from "./commanderTurnPort.ts";
import { INBOX_WAKE_TEXT } from "./agentStatusWatch.ts";
import { createTriggerStore, type TriggerStore } from "./triggerStore.ts";

let dir: string;
let store: TriggerStore;

beforeEach(async () => {
  dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "commander-wake-"));
  store = createTriggerStore({ rootDir: dir });
  // bg-1 is a background agent that cmd started.
  await store.registerBackgroundThread("bg-1", "cmd");
});

afterEach(async () => {
  await NodeFSP.rm(dir, { recursive: true, force: true });
});

const commanderThreadFake = {
  projectId: "project-test",
  modelSelection: { instanceId: "sparky", model: "test-model" } as ModelSelection,
  runtimeMode: "full-access" as const,
};

const session = (threadId: string, status: string, extra: Record<string, unknown> = {}) =>
  ({
    type: "thread.session-set",
    payload: {
      threadId,
      session: {
        threadId,
        status,
        activeTurnId: status === "running" ? "turn-1" : null,
        lastError: null,
        ...extra,
      },
    },
  }) as unknown as OrchestrationEvent;

const userMessage = (threadId: string) =>
  ({
    type: "thread.message-sent",
    payload: { threadId, messageId: `${threadId}-start`, role: "user", text: "Go", streaming: false, turnId: null },
  }) as unknown as OrchestrationEvent;

const assistantDone = (threadId: string, messageId: string) =>
  ({
    type: "thread.message-sent",
    payload: { threadId, messageId, role: "assistant", text: "done", streaming: false, turnId: null },
  }) as unknown as OrchestrationEvent;

const approvalRequested = (threadId: string) =>
  ({
    type: "thread.activity-appended",
    payload: {
      threadId,
      activity: { kind: "approval.requested", summary: "Approve", tone: "info", turnId: null },
    },
  }) as unknown as OrchestrationEvent;

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup() {
  const commands: OrchestrationCommand[] = [];
  const inboxWrites: Array<{ commanderId: string; threadId: string; text: string }> = [];
  let counter = 0;
  const automation = makeCommanderAutomation({
    triggers: store,
    activityLog: { appendActivity: async () => undefined },
    dispatch: async (command) => {
      commands.push(command);
    },
    judgeFor: () => async () => ({ matchesGoal: true }),
    commanderThread: async () => commanderThreadFake,
    agentInbox: {
      // The host wakes the Commander after every inbox write, as the layer's listener does.
      enqueue: async (input) => {
        inboxWrites.push(input);
        automation.wakeCommander(input.commanderId);
      },
    },
    readAgent: async () => null,
    isActiveCommander: async () => true,
    newId: () => `id-${++counter}`,
    now: () => "2026-12-10T10:00:00.000Z",
  });
  const starts = () => commands.filter((c) => c.type === "thread.turn.start");
  return { automation, commands, inboxWrites, starts };
}

describe("Commander wake-up", () => {
  it("wakes an idle Commander when a background agent finishes, with its reply in the inbox", async () => {
    const { automation, inboxWrites, starts } = setup();
    await automation.handleOrchestrationEvent(userMessage("bg-1"));
    await automation.handleOrchestrationEvent(session("bg-1", "running"));
    await automation.handleOrchestrationEvent(assistantDone("bg-1", "m1"));
    await automation.handleOrchestrationEvent(session("bg-1", "ready"));
    await flush();

    expect(inboxWrites).toEqual([{ commanderId: "cmd", threadId: "bg-1", text: "Thread bg-1 finished:\ndone" }]);
    expect(starts()).toHaveLength(1);
    const turn = starts()[0];
    expect(turn?.type === "thread.turn.start" && turn.message.text).toBe(INBOX_WAKE_TEXT);
    expect(turn?.type === "thread.turn.start" && turn.threadId).toBe("cmd");
  });

  it("wakes an idle Commander when a background agent fails", async () => {
    const { automation, inboxWrites, starts } = setup();
    await automation.handleOrchestrationEvent(userMessage("bg-1"));
    await automation.handleOrchestrationEvent(session("bg-1", "running"));
    await automation.handleOrchestrationEvent(session("bg-1", "error", { lastError: "provider crashed" }));
    await flush();

    expect(inboxWrites).toEqual([
      { commanderId: "cmd", threadId: "bg-1", text: "Thread bg-1 failed: provider crashed" },
    ]);
    expect(starts()).toHaveLength(1);
  });

  it("wakes an idle Commander when a background agent is blocked on approval", async () => {
    const { automation, inboxWrites, starts } = setup();
    await automation.handleOrchestrationEvent(userMessage("bg-1"));
    await automation.handleOrchestrationEvent(approvalRequested("bg-1"));
    await flush();

    expect(inboxWrites).toEqual([
      { commanderId: "cmd", threadId: "bg-1", text: "Thread bg-1 is blocked: It is waiting for your approval." },
    ]);
    expect(starts()).toHaveLength(1);
  });

  it("does not start a turn while the Commander is running, and queues the wake for when it ends", async () => {
    await store.registerBackgroundThread("bg-2", "cmd");
    const { automation, starts } = setup();
    await automation.handleOrchestrationEvent(session("cmd", "running"));
    await automation.handleOrchestrationEvent(userMessage("bg-1"));
    await automation.handleOrchestrationEvent(assistantDone("bg-1", "m1"));
    await automation.handleOrchestrationEvent(session("bg-1", "ready"));
    await automation.handleOrchestrationEvent(userMessage("bg-2"));
    await automation.handleOrchestrationEvent(approvalRequested("bg-2"));
    await flush();
    // Two wake reasons arrived during the Commander's turn. Neither starts one now.
    expect(starts()).toHaveLength(0);

    // The Commander's turn ends. Exactly one wake turn starts, not one per reason.
    await automation.handleOrchestrationEvent(session("cmd", "ready"));
    await flush();
    expect(starts()).toHaveLength(1);
  });

  it("does not double-start while a wake turn is in progress", async () => {
    const { automation, starts } = setup();
    await automation.handleOrchestrationEvent(userMessage("bg-1"));
    await automation.handleOrchestrationEvent(approvalRequested("bg-1"));
    await flush();
    expect(starts()).toHaveLength(1);

    // While the wake turn runs, the Commander starts running and another agent fails.
    await automation.handleOrchestrationEvent(session("cmd", "running"));
    await automation.handleOrchestrationEvent(session("bg-1", "error", { lastError: "boom" }));
    await flush();
    expect(starts()).toHaveLength(1);

    // The wake turn ends. The queued wake runs once, after the Commander is idle.
    await automation.handleOrchestrationEvent(session("cmd", "ready"));
    await automation.handleOrchestrationEvent(assistantDone("cmd", "reply-1"));
    await flush();
    expect(starts()).toHaveLength(2);
  });

  it("starts an on-demand wake for an idle Commander, but not for a running one", async () => {
    const { automation, starts } = setup();
    await automation.handleOrchestrationEvent(session("cmd", "running"));
    automation.wakeCommander("cmd");
    await flush();
    expect(starts()).toHaveLength(0);

    await automation.handleOrchestrationEvent(session("cmd", "ready"));
    await flush();
    expect(starts()).toHaveLength(1);
  });

  it("starts every wake turn hidden, so inbox prompts never appear in the Commander's chat", async () => {
    const { automation, commands } = setup();
    await automation.handleOrchestrationEvent(userMessage("bg-1"));
    await automation.handleOrchestrationEvent(approvalRequested("bg-1"));
    await automation.handleOrchestrationEvent(session("bg-1", "ready"));
    await flush();

    const turns = commands.filter((c) => c.type === "thread.turn.start");
    expect(turns.length).toBeGreaterThan(0);
    for (const turn of turns) {
      expect(turn.type === "thread.turn.start" && turn.message.hidden).toBe(true);
    }
  });
});

describe("Commander turn port", () => {
  it("writes inbox-driven turns as hidden messages", async () => {
    const commands: OrchestrationCommand[] = [];
    const startTurn = makeStartCommanderTurn({
      dispatch: async (command) => {
        commands.push(command);
      },
      newCommandId: () => "cmd-1",
      now: () => "2026-12-10T10:00:00.000Z",
    });
    await startTurn({ commanderId: "cmd", messageId: "m1", text: "Thread bg-1 finished" });
    expect(commands[0]).toMatchObject({
      type: "thread.turn.start",
      threadId: "cmd",
      message: { role: "user", text: "Thread bg-1 finished", hidden: true },
    });
  });
});
