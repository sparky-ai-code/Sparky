// @effect-diagnostics nodeBuiltinImport:off
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import type {
  ModelSelection,
  OrchestrationCommand,
  OrchestrationEvent,
} from "@sparky/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { makeCommanderAutomation, toCommanderActivityEntry } from "./commanderAutomation.ts";
import { STATUS_CHECK_INTERVAL_MS } from "./agentStatusWatch.ts";
import { createTriggerStore, type TriggerStore } from "./triggerStore.ts";
import type { TriggerActivityEntry } from "./triggerRunner.ts";

let dir: string;
let store: TriggerStore;

beforeEach(async () => {
  dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "commander-automation-"));
  store = createTriggerStore({ rootDir: dir });
});

afterEach(async () => {
  await NodeFSP.rm(dir, { recursive: true, force: true });
});

// Inbox port for tests that do not exercise the inbox itself.
const agentInboxFake = {
  enqueue: async () => undefined,
  pendingCount: async () => 0,
};

// Commander thread settings for background thread creation in tests.
const commanderThreadFake = {
  projectId: "project-test",
  modelSelection: { instanceId: "sparky", model: "test-model" } as ModelSelection,
  runtimeMode: "full-access" as const,
};

const activityEntry = (overrides: Partial<TriggerActivityEntry>): TriggerActivityEntry => ({
  commanderId: "cmd",
  triggerId: "t1",
  triggerName: "Weekly summary",
  threadId: "bg-1",
  finishedAt: "2026-12-05T10:00:00.000Z",
  resolution: "matched",
  silentRetries: 0,
  escalated: false,
  shownInChat: false,
  ...overrides,
});

describe("toCommanderActivityEntry", () => {
  it("maps a match", () => {
    expect(toCommanderActivityEntry(activityEntry({}))).toEqual({
      kind: "background-thread",
      request: "Weekly summary",
      backgroundThreadId: "bg-1",
      finishedAt: "2026-12-05T10:00:00.000Z",
      matched: true,
      silentRetries: 0,
      escalated: false,
    });
  });

  it("maps an exhausted failure with its retry count", () => {
    const mapped = toCommanderActivityEntry(
      activityEntry({ resolution: "failed", silentRetries: 3, escalated: true }),
    );
    expect(mapped).toMatchObject({ matched: false, silentRetries: 3, escalated: true });
  });

  it("leaves matched unknown for an error and adds a note", () => {
    const mapped = toCommanderActivityEntry(
      activityEntry({ resolution: "errored", escalated: true }),
    );
    expect(mapped.matched).toBeUndefined();
    expect(mapped.note).toContain("error");
  });
});

describe("makeCommanderAutomation", () => {
  it("runs a trigger end to end: judge says no, one retry, judge says yes, logged", async () => {
    const verdicts = ['{"matches": false}', '{"matches": true}'];
    const activity: Array<{ commanderId: string; entry: Record<string, unknown> }> = [];
    const commands: OrchestrationCommand[] = [];
    let counter = 0;

    await store.create({
      commanderId: "cmd",
      name: "Weekly summary",
      goal: "three bullets",
      threadId: "bg-1",
      displayMode: "failures",
    });

    const automation = makeCommanderAutomation({
      triggers: store,
      activityLog: {
        appendActivity: async (commanderId, entry) => {
          activity.push({ commanderId, entry: entry as unknown as Record<string, unknown> });
        },
      },
      dispatch: async (command) => {
        commands.push(command);
      },
      judgeFor: () => async () => ({ matchesGoal: verdicts.shift() === '{"matches": true}' }),
      commanderThread: async () => commanderThreadFake,
      agentInbox: agentInboxFake,
      readAgent: async () => null,
      isActiveCommander: async () => true,
      newId: () => `id-${++counter}`,
      now: () => "2026-12-05T10:00:00.000Z",
    });

    const finished = (threadId: string, messageId: string) =>
      ({
        type: "thread.message-sent",
        payload: { threadId, messageId, role: "assistant", text: "output", streaming: false, turnId: null },
      }) as unknown as OrchestrationEvent;

    await automation.handleOrchestrationEvent(finished("bg-1", "m1"));
    // One silent follow-up was sent on the triggered thread.
    expect(commands.filter((c) => c.type === "thread.turn.start")).toHaveLength(1);

    await automation.handleOrchestrationEvent(finished("bg-1", "m2"));
    // The trigger outcome is one background-thread row. The inbox report also writes status rows.
    const triggerRows = activity.filter((a) => a.entry.kind === "background-thread");
    expect(triggerRows).toHaveLength(1);
    expect(triggerRows[0]?.commanderId).toBe("cmd");
    expect(triggerRows[0]?.entry).toMatchObject({ matched: true, silentRetries: 1 });
    // Finish the Commander turn (running, then idle with no active turn) so the inbox message completes and its timer clears.
    const session = (status: string, activeTurnId: string | null) =>
      ({
        type: "thread.session-set",
        payload: { threadId: "cmd", session: { threadId: "cmd", status, activeTurnId, lastError: null } },
      }) as unknown as OrchestrationEvent;
    await automation.handleOrchestrationEvent(session("running", "turn-cmd"));
    await automation.handleOrchestrationEvent(session("ready", null));
    // Failures display mode: a match is not posted to chat.
    expect(commands.some((c) => c.type === "thread.activity.append")).toBe(false);
  });

  it("exposes lifecycle hooks for un-command and background deletes", async () => {
    const automation = makeCommanderAutomation({
      triggers: store,
      activityLog: { appendActivity: async () => undefined },
      dispatch: async () => undefined,
      judgeFor: () => async () => ({ matchesGoal: true }),
      commanderThread: async () => commanderThreadFake,
      agentInbox: agentInboxFake,
      readAgent: async () => null,
      isActiveCommander: async () => true,
      newId: () => "x",
      now: () => "2026-12-05T10:00:00.000Z",
    });
    expect(automation.hooks.stopAutomation).toBeDefined();
  });

  it("logs unknown status without an inbox wake, trigger retry or replacement launch", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    try {
      await store.registerBackgroundThread("bg-2", "cmd");
      const appendActivity = vi.fn(async () => undefined);
      const dispatch = vi.fn(async () => undefined);
      const enqueue = vi.fn(async () => undefined);
      const settleAssignment = vi.fn(async () => undefined);
      const automation = makeCommanderAutomation({
        triggers: store,
        activityLog: { appendActivity },
        dispatch,
        judgeFor: () => async () => ({ matchesGoal: false }),
        commanderThread: async () => commanderThreadFake,
        agentInbox: { ...agentInboxFake, enqueue },
        settleAssignment,
        readAgent: async () => ({ sessionStatus: "running", lastError: null }),
        isActiveCommander: async () => true,
        newId: () => "x",
        now: () => "2026-12-05T10:00:00.000Z",
      });
      await automation.handleOrchestrationEvent({
        type: "thread.message-sent",
        payload: { threadId: "bg-2", messageId: "u1", role: "user", text: "go", turnId: null, streaming: false },
      } as unknown as OrchestrationEvent);
      await vi.advanceTimersByTimeAsync(18 * STATUS_CHECK_INTERVAL_MS);
      expect(appendActivity).toHaveBeenCalledExactlyOnceWith("cmd", expect.objectContaining({
        request: "Worker status unknown",
        backgroundThreadId: "bg-2",
        silentRetries: 0,
        escalated: false,
      }));
      expect(enqueue).not.toHaveBeenCalled();
      expect(settleAssignment).not.toHaveBeenCalled();
      expect(dispatch).not.toHaveBeenCalled();
      await automation.handleOrchestrationEvent({
        type: "thread.session-set",
        payload: { threadId: "bg-2", session: { threadId: "bg-2", status: "error", lastError: "crash" } },
      } as unknown as OrchestrationEvent);
      expect(settleAssignment).toHaveBeenCalledExactlyOnceWith("bg-2", "failed");
      expect(enqueue).toHaveBeenCalledExactlyOnceWith({ commanderId: "cmd", threadId: "bg-2", text: "Thread bg-2 failed: crash" });
      expect(dispatch).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("watches a background thread only while its Commander is commanded", async () => {
    vi.useFakeTimers();
    try {
      await store.registerBackgroundThread("bg-2", "cmd");
      const reads: string[] = [];
      let commanded = false;
      const automation = makeCommanderAutomation({
        triggers: store,
        activityLog: { appendActivity: async () => undefined },
        dispatch: async () => undefined,
        judgeFor: () => async () => ({ matchesGoal: true }),
        commanderThread: async () => commanderThreadFake,
        agentInbox: agentInboxFake,
        readAgent: async (threadId) => {
          reads.push(threadId);
          return { sessionStatus: "running", lastError: null };
        },
        isActiveCommander: async () => commanded,
        newId: () => "x",
        now: () => "2026-12-05T10:00:00.000Z",
      });
      const userMessage = {
        type: "thread.message-sent",
        payload: { threadId: "bg-2", messageId: "u1", role: "user", text: "go", turnId: null, streaming: false },
      } as unknown as OrchestrationEvent;

      // Un-commanded: a late follow-up from a judge must not start a watch.
      await automation.handleOrchestrationEvent(userMessage);
      await vi.advanceTimersByTimeAsync(STATUS_CHECK_INTERVAL_MS);
      expect(reads).toEqual([]);

      // Re-commanded: the next message is watched again.
      commanded = true;
      await automation.handleOrchestrationEvent(userMessage);
      await vi.advanceTimersByTimeAsync(STATUS_CHECK_INTERVAL_MS);
      expect(reads).toEqual(["bg-2"]);
    } finally {
      vi.useRealTimers();
    }
  });
});
