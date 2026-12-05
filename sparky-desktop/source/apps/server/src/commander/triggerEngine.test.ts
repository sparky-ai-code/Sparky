// @effect-diagnostics nodeBuiltinImport:off
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import type { OrchestrationEvent } from "@sparky/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { makeBackgroundRunner, type BackgroundThreadPorts } from "./backgroundRunner.ts";
import { createTriggerStore, type TriggerStore } from "./triggerStore.ts";
import {
  finishedEventFromOrchestration,
  makeTriggerEngine,
  type OutputJudge,
} from "./triggerEngine.ts";
import type { TriggerActivityEntry } from "./triggerRunner.ts";

let dir: string;
let store: TriggerStore;

beforeEach(async () => {
  dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "commander-trigger-"));
  store = createTriggerStore({ rootDir: dir, now: () => "2026-12-05T10:00:00.000Z" });
});

afterEach(async () => {
  await NodeFSP.rm(dir, { recursive: true, force: true });
});

function messageSent(threadId: string, messageId: string, text: string, streaming = false) {
  return {
    type: "thread.message-sent",
    payload: { threadId, messageId, role: "assistant", text, streaming, turnId: null },
  } as unknown as OrchestrationEvent;
}

function sessionError(threadId: string, lastError: string | null) {
  return {
    type: "thread.session-set",
    payload: {
      threadId,
      session: { threadId, status: "error", lastError, activeTurnId: null },
    },
  } as unknown as OrchestrationEvent;
}

function fixture(judge: OutputJudge) {
  const startedTurns: Array<{ threadId: string; text: string }> = [];
  const deleted: string[] = [];
  const activity: TriggerActivityEntry[] = [];
  const chat: Array<{ resolution: string; output: string }> = [];
  const inbox: string[] = [];
  let threadCounter = 0;

  const ports: BackgroundThreadPorts = {
    createBackgroundThread: async () => undefined,
    startTurn: async (input) => {
      startedTurns.push(input);
    },
    deleteThread: async (threadId) => {
      deleted.push(threadId);
    },
    newThreadId: () => `bg-${++threadCounter}`,
  };
  const background = makeBackgroundRunner({ store, ports });
  const engine = makeTriggerEngine({
    store,
    background,
    judgeOutput: judge,
    appendActivity: async (entry) => {
      activity.push(entry);
    },
    reportToInbox: async ({ message }) => {
      inbox.push(message);
    },
    showInChat: async ({ resolution, output }) => {
      chat.push({ resolution, output });
    },
    now: () => "2026-12-05T10:00:00.000Z",
  });
  return { engine, background, startedTurns, deleted, activity, chat, inbox };
}

describe("finishedEventFromOrchestration", () => {
  it("maps a completed assistant message to a finished event", () => {
    const mapped = finishedEventFromOrchestration(messageSent("bg-1", "m1", "done"));
    expect(mapped?.event).toEqual({ threadId: "bg-1", output: "done", errored: false });
  });

  it("ignores user messages and streaming chunks", () => {
    const user = {
      type: "thread.message-sent",
      payload: { threadId: "bg-1", messageId: "u1", role: "user", text: "hi", streaming: false },
    } as unknown as OrchestrationEvent;
    expect(finishedEventFromOrchestration(user)).toBeNull();
    expect(finishedEventFromOrchestration(messageSent("bg-1", "m2", "part", true))).toBeNull();
  });

  it("maps a session that ended in error to an errored event", () => {
    const mapped = finishedEventFromOrchestration(sessionError("bg-1", "boom"));
    expect(mapped?.event).toEqual({ threadId: "bg-1", output: "boom", errored: true });
  });
});

describe("trigger engine end to end", () => {
  it("summons a background thread, retries on mismatch, and logs a match", async () => {
    const verdicts = [false, true];
    const { engine, background, startedTurns, activity, chat, inbox } = fixture(async () => ({
      matchesGoal: verdicts.shift() ?? false,
    }));

    const cmd = "commander-1";
    await store.create({ commanderId: cmd, name: "Summary", goal: "three bullets", threadId: null, displayMode: "failures" });
    const threadId = await background.summon({ commanderId: cmd, title: "Bg", prompt: "write it" });
    expect(startedTurns).toEqual([{ threadId, text: "write it" }]);

    await engine.handleOrchestrationEvent(messageSent(threadId, "m1", "one paragraph"));
    expect(startedTurns).toHaveLength(2);
    expect(startedTurns[1]?.text).toContain("follow-up 1");

    await engine.handleOrchestrationEvent(messageSent(threadId, "m2", "- a\n- b\n- c"));
    expect(activity).toHaveLength(1);
    expect(activity[0]).toMatchObject({ resolution: "matched", silentRetries: 1, shownInChat: false });
    expect(chat).toEqual([]);
    expect(inbox).toHaveLength(1);
    expect(inbox[0]).toContain("matched");
  });

  it("ignores a repeated message id", async () => {
    const { engine, background, activity } = fixture(async () => ({ matchesGoal: true }));
    await store.create({ commanderId: "c", name: "T", goal: "g", threadId: null, displayMode: "all" });
    const threadId = await background.summon({ commanderId: "c", title: "Bg", prompt: "p" });
    await engine.handleOrchestrationEvent(messageSent(threadId, "same", "x"));
    await engine.handleOrchestrationEvent(messageSent(threadId, "same", "x"));
    expect(activity).toHaveLength(1);
  });

  it("does not fire triggers for a thread that is not watched", async () => {
    const { engine, activity } = fixture(async () => ({ matchesGoal: true }));
    await store.create({ commanderId: "c", name: "T", goal: "g", threadId: "other", displayMode: "all" });
    await engine.handleOrchestrationEvent(messageSent("unrelated", "m1", "x"));
    expect(activity).toEqual([]);
  });

  it("fails loudly and surfaces in chat when no judge can run", async () => {
    const { engine, background, activity, chat } = fixture(async () => {
      throw new Error("no output judge configured");
    });
    await store.create({ commanderId: "c", name: "T", goal: "g", threadId: null, displayMode: "none" });
    const threadId = await background.summon({ commanderId: "c", title: "Bg", prompt: "p" });
    await engine.handleOrchestrationEvent(messageSent(threadId, "m1", "x"));
    expect(activity[0]).toMatchObject({ resolution: "errored", shownInChat: true });
    expect(chat[0]?.output).toBe("no output judge configured");
  });

  it("disables a Commander's triggers through the stopAutomation hook", async () => {
    const { engine } = fixture(async () => ({ matchesGoal: true }));
    await store.create({ commanderId: "c", name: "T", goal: "g", threadId: null, displayMode: "all" });
    await engine.hooks.stopAutomation("c");
    const [trigger] = await store.listForCommander("c");
    expect(trigger?.enabled).toBe(false);
  });
});

describe("background runner", () => {
  it("refuses to delete a thread that is not a background thread of ours", async () => {
    const { background, deleted } = fixture(async () => ({ matchesGoal: true }));
    expect(await background.deleteBackgroundThread("user-thread")).toBe(false);
    expect(deleted).toEqual([]);
  });

  it("deletes a background thread and forgets it", async () => {
    const { background, deleted } = fixture(async () => ({ matchesGoal: true }));
    const threadId = await background.summon({ commanderId: "c", title: "Bg", prompt: "p" });
    expect(await background.deleteBackgroundThread(threadId)).toBe(true);
    expect(deleted).toEqual([threadId]);
    expect(await store.backgroundOwner(threadId)).toBeNull();
  });
});
