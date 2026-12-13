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
  // Unread inbox entries, one element per message, keyed by Commander. Reading (sparky_inbox_check)
  // removes them, as the real inbox does.
  const unread: string[] = [];
  let counter = 0;
  const agentInbox = {
    // The host wakes the Commander after every inbox write, as the layer's listener does.
    enqueue: async (input: { commanderId: string; threadId: string; text: string }) => {
      inboxWrites.push(input);
      unread.push(input.commanderId);
      automation.wakeCommander(input.commanderId);
    },
    pendingCount: async (commanderId: string) => unread.filter((id) => id === commanderId).length,
  };
  const automation = makeCommanderAutomation({
    triggers: store,
    activityLog: { appendActivity: async () => undefined },
    dispatch: async (command) => {
      commands.push(command);
    },
    judgeFor: () => async () => ({ matchesGoal: true }),
    commanderThread: async () => commanderThreadFake,
    agentInbox,
    readAgent: async () => null,
    isActiveCommander: async () => true,
    newId: () => `id-${++counter}`,
    now: () => "2026-12-10T10:00:00.000Z",
  });
  const starts = () => commands.filter((c) => c.type === "thread.turn.start");
  // A Commander turn's sparky_inbox_check: reads and clears every unread message.
  const readInbox = (commanderId: string) => {
    for (let i = unread.length - 1; i >= 0; i -= 1) {
      if (unread[i] === commanderId) unread.splice(i, 1);
    }
  };
  return { automation, commands, inboxWrites, starts, agentInbox, readInbox };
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

  it("starts an on-demand wake for an idle Commander with unread mail, but not for a running one", async () => {
    const { automation, agentInbox, starts } = setup();
    await automation.handleOrchestrationEvent(session("cmd", "running"));
    await agentInbox.enqueue({ commanderId: "cmd", threadId: "bg-1", text: "note" });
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

describe("Commander wake-up needs an unread message", () => {
  it("sends no wake-up when the inbox is empty", async () => {
    const { automation, starts } = setup();
    automation.wakeCommander("cmd");
    await flush();
    expect(starts()).toHaveLength(0);
  });

  it("sends exactly one wake-up for one unread message, even when requested again", async () => {
    const { automation, inboxWrites, starts } = setup();
    await automation.handleOrchestrationEvent(userMessage("bg-1"));
    await automation.handleOrchestrationEvent(approvalRequested("bg-1"));
    automation.wakeCommander("cmd");
    automation.wakeCommander("cmd");
    await flush();

    expect(inboxWrites).toHaveLength(1);
    expect(starts()).toHaveLength(1);
    const turn = starts()[0];
    expect(turn?.type === "thread.turn.start" && turn.message.text).toBe(INBOX_WAKE_TEXT);
  });

  it("does not send a second wake-up for a message its own turn already read", async () => {
    const { automation, agentInbox, readInbox, starts } = setup();
    await agentInbox.enqueue({ commanderId: "cmd", threadId: "bg-1", text: "Thread bg-1 finished:\ndone" });
    await flush();
    expect(starts()).toHaveLength(1);

    // The wake's turn starts, its sparky_inbox_check reads the message, and a second request for
    // that same message arrives during the turn. When the turn ends, nothing is unread, so no turn starts.
    await automation.handleOrchestrationEvent(session("cmd", "running"));
    readInbox("cmd");
    automation.wakeCommander("cmd");
    await automation.handleOrchestrationEvent(session("cmd", "ready"));
    await flush();
    expect(starts()).toHaveLength(1);
  });

  it("sends no wake-up for a queued wake whose message the running turn already read", async () => {
    const { automation, readInbox, starts } = setup();
    await automation.handleOrchestrationEvent(session("cmd", "running"));
    await automation.handleOrchestrationEvent(userMessage("bg-1"));
    await automation.handleOrchestrationEvent(approvalRequested("bg-1"));
    // The running turn calls sparky_inbox_check before it ends, so the message is no longer unread.
    readInbox("cmd");
    await automation.handleOrchestrationEvent(session("cmd", "ready"));
    await flush();

    expect(starts()).toHaveLength(0);
  });

  it("does not re-send a wake-up for messages that were already read", async () => {
    const { automation, readInbox, starts } = setup();
    await automation.handleOrchestrationEvent(userMessage("bg-1"));
    await automation.handleOrchestrationEvent(approvalRequested("bg-1"));
    await flush();
    expect(starts()).toHaveLength(1);

    // The wake turn reads the inbox and ends. No new message arrives.
    readInbox("cmd");
    await automation.handleOrchestrationEvent(session("cmd", "running"));
    await automation.handleOrchestrationEvent(session("cmd", "ready"));
    automation.wakeCommander("cmd");
    await flush();

    expect(starts()).toHaveLength(1);
  });
});

describe("Commander wake-up is not doubled", () => {
  it("sends exactly one wake-up when one message is written twice in quick succession", async () => {
    const { automation, agentInbox, readInbox, starts } = setup();
    await agentInbox.enqueue({ commanderId: "cmd", threadId: "bg-1", text: "Thread bg-1 finished" });
    await agentInbox.enqueue({ commanderId: "cmd", threadId: "bg-1", text: "Thread bg-1 finished" });
    await flush();
    expect(starts()).toHaveLength(1);

    // The wake turn runs, reads the inbox, and ends. No second wake follows.
    await automation.handleOrchestrationEvent(session("cmd", "running"));
    readInbox("cmd");
    await automation.handleOrchestrationEvent(session("cmd", "ready"));
    await flush();
    expect(starts()).toHaveLength(1);
  });

  it("sends exactly one wake-up for two messages that arrive in one burst", async () => {
    const { automation, agentInbox, readInbox, starts } = setup();
    await agentInbox.enqueue({ commanderId: "cmd", threadId: "bg-1", text: "first" });
    await agentInbox.enqueue({ commanderId: "cmd", threadId: "bg-2", text: "second" });
    await flush();
    expect(starts()).toHaveLength(1);

    await automation.handleOrchestrationEvent(session("cmd", "running"));
    readInbox("cmd");
    await automation.handleOrchestrationEvent(session("cmd", "ready"));
    await flush();
    expect(starts()).toHaveLength(1);
  });

  it("does not send a queued wake-up whose messages the turn ahead of it already read", async () => {
    const { automation, agentInbox, readInbox, starts } = setup();
    // A Commander turn is already in the inbox queue when the report arrives.
    void automation.askCommander("cmd", "What is open?").catch(() => undefined);
    await flush();
    expect(starts()).toHaveLength(1);

    // The report arrives and queues a wake behind that turn.
    await agentInbox.enqueue({ commanderId: "cmd", threadId: "bg-1", text: "Thread bg-1 finished" });
    await flush();
    expect(starts()).toHaveLength(1);

    // The turn ahead reads the inbox and ends. The queued wake finds nothing unread and starts no turn.
    await automation.handleOrchestrationEvent(session("cmd", "running"));
    readInbox("cmd");
    await automation.handleOrchestrationEvent(session("cmd", "ready"));
    await flush();
    expect(starts()).toHaveLength(1);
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

// Regression: sparky_thread_message used to leave an idle recipient asleep. Its message sat in the
// hidden inbox until someone else woke it. The recipient here is an ordinary thread, not a Commander.
describe("regular thread wake-up for an agent message", () => {
  it("wakes an idle thread with one hidden turn that reads the inbox", async () => {
    const { agentInbox, starts } = setup();
    await agentInbox.enqueue({ commanderId: "plain-1", threadId: "sender", text: "Review tests." });
    await flush();

    expect(starts()).toHaveLength(1);
    const turn = starts()[0];
    expect(turn).toMatchObject({
      type: "thread.turn.start",
      threadId: "plain-1",
      message: { role: "user", text: INBOX_WAKE_TEXT, hidden: true },
    });
  });

  it("does not start a second turn for a message sent to a running thread, and wakes it once the turn ends", async () => {
    const { automation, agentInbox, starts } = setup();
    await automation.handleOrchestrationEvent(session("plain-1", "running"));
    await agentInbox.enqueue({ commanderId: "plain-1", threadId: "sender", text: "Status?" });
    await flush();
    expect(starts()).toHaveLength(0);

    await automation.handleOrchestrationEvent(session("plain-1", "ready"));
    await flush();
    expect(starts()).toHaveLength(1);
  });

  it("starts no turn when the running turn already read the message", async () => {
    const { automation, agentInbox, starts, readInbox } = setup();
    await automation.handleOrchestrationEvent(session("plain-1", "running"));
    await agentInbox.enqueue({ commanderId: "plain-1", threadId: "sender", text: "Status?" });
    readInbox("plain-1");
    await automation.handleOrchestrationEvent(session("plain-1", "ready"));
    await flush();

    expect(starts()).toHaveLength(0);
  });
});
