// @effect-diagnostics nodeBuiltinImport:off
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import type { OrchestrationCommand, OrchestrationEvent } from "@sparky/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { makeBackgroundRunner, type BackgroundThreadPorts } from "./backgroundRunner.ts";
import { makeCommanderChat } from "./commanderChat.ts";
import { makeOutputJudge } from "./outputJudge.ts";
import { makeTriggerEngine } from "./triggerEngine.ts";
import { createTriggerStore, type TriggerStore } from "./triggerStore.ts";
import type { TriggerDisplayMode } from "./triggerPolicy.ts";
import type { TriggerActivityEntry } from "./triggerRunner.ts";

const COMMANDER = "commander-1";

let dir: string;
let store: TriggerStore;

beforeEach(async () => {
  dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "commander-e2e-"));
  store = createTriggerStore({ rootDir: dir });
});

afterEach(async () => {
  await NodeFSP.rm(dir, { recursive: true, force: true });
});

function assistantMessage(threadId: string, messageId: string, text: string) {
  return {
    type: "thread.message-sent",
    payload: { threadId, messageId, role: "assistant", text, streaming: false, turnId: null },
  } as unknown as OrchestrationEvent;
}

/**
 * Wires the real judge, runner, engine, background runner, and chat post.
 * Only the model reply (`replies`), the thread commands, and the inbox are faked.
 */
function wire(replies: string[]) {
  const prompts: string[] = [];
  const startedTurns: Array<{ threadId: string; text: string }> = [];
  const dispatched: OrchestrationCommand[] = [];
  const activity: TriggerActivityEntry[] = [];
  const inbox: string[] = [];
  let threadCounter = 0;
  let idCounter = 0;

  const judge = makeOutputJudge(async (prompt) => {
    prompts.push(prompt);
    return replies.shift() ?? "";
  });
  const ports: BackgroundThreadPorts = {
    createBackgroundThread: async () => undefined,
    startTurn: async (input) => {
      startedTurns.push(input);
    },
    deleteThread: async () => undefined,
    newThreadId: () => `bg-${++threadCounter}`,
  };
  const background = makeBackgroundRunner({ store, ports });
  const chat = makeCommanderChat({
    dispatch: async (command) => {
      dispatched.push(command);
    },
    newCommandId: () => `cmd-${++idCounter}`,
    newEventId: () => `evt-${++idCounter}`,
    now: () => "2026-12-05T10:00:00.000Z",
  });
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
    showInChat: chat.showInChat,
    now: () => "2026-12-05T10:00:00.000Z",
  });
  return { engine, background, prompts, startedTurns, dispatched, activity, inbox };
}

async function createTrigger(displayMode: TriggerDisplayMode) {
  await store.create({
    commanderId: COMMANDER,
    name: "Weekly summary",
    goal: "a summary with exactly three bullets",
    threadId: null,
    displayMode,
  });
}

describe("trigger end to end", () => {
  it("retries once after a mismatch, logs the match, and stays silent in failures mode", async () => {
    const h = wire([
      '{"matches": false}',
      '{"matches": true}',
    ]);
    await createTrigger("failures");
    const threadId = await h.background.summon({ commanderId: COMMANDER, title: "Summary", prompt: "write it" });

    await h.engine.handleOrchestrationEvent(assistantMessage(threadId, "m1", "one paragraph"));
    // The mismatch triggered exactly one silent follow-up turn.
    expect(h.startedTurns).toHaveLength(2);
    expect(h.startedTurns[1]?.text).toContain("follow-up 1");

    await h.engine.handleOrchestrationEvent(assistantMessage(threadId, "m2", "- a\n- b\n- c"));
    expect(h.prompts).toHaveLength(2);
    expect(h.activity).toHaveLength(1);
    expect(h.activity[0]).toMatchObject({
      resolution: "matched",
      silentRetries: 1,
      escalated: false,
      shownInChat: false,
    });
    // Failures mode: a match is never shown in chat.
    expect(h.dispatched).toEqual([]);
    expect(h.inbox).toHaveLength(1);
  });

  it("escalates to chat after three failed retries in failures mode", async () => {
    const h = wire(['{"matches": false}', '{"matches": false}', '{"matches": false}', '{"matches": false}']);
    await createTrigger("failures");
    const threadId = await h.background.summon({ commanderId: COMMANDER, title: "Summary", prompt: "write it" });

    for (let i = 0; i < 4; i++) {
      await h.engine.handleOrchestrationEvent(assistantMessage(threadId, `m${i}`, `attempt ${i}`));
    }
    expect(h.activity[0]).toMatchObject({ resolution: "failed", silentRetries: 3, escalated: true, shownInChat: true });
    expect(h.dispatched).toHaveLength(1);
    const command = h.dispatched[0];
    expect(command?.type).toBe("thread.activity.append");
    if (command?.type === "thread.activity.append") {
      expect(command.threadId).toBe(COMMANDER);
      expect(command.activity.tone).toBe("info");
      expect(command.activity.summary).toContain("did not meet the request");
    }
  });

  it("hides a retry-exhausted failure in none mode but still logs it", async () => {
    const h = wire(['{"matches": false}', '{"matches": false}', '{"matches": false}', '{"matches": false}']);
    await createTrigger("none");
    const threadId = await h.background.summon({ commanderId: COMMANDER, title: "Summary", prompt: "write it" });
    for (let i = 0; i < 4; i++) {
      await h.engine.handleOrchestrationEvent(assistantMessage(threadId, `m${i}`, `attempt ${i}`));
    }
    expect(h.activity[0]).toMatchObject({ escalated: true, shownInChat: false });
    expect(h.dispatched).toEqual([]);
  });

  it("always posts an error to chat, even in none mode, and does not retry", async () => {
    const h = wire([]);
    await createTrigger("none");
    const threadId = await h.background.summon({ commanderId: COMMANDER, title: "Summary", prompt: "write it" });
    await h.engine.handleOrchestrationEvent({
      type: "thread.session-set",
      payload: {
        threadId,
        session: { threadId, status: "error", lastError: "provider crashed", activeTurnId: null },
      },
    } as unknown as OrchestrationEvent);

    expect(h.startedTurns).toHaveLength(1); // only the original prompt; no retry
    expect(h.activity[0]).toMatchObject({ resolution: "errored", shownInChat: true });
    expect(h.dispatched).toHaveLength(1);
    const command = h.dispatched[0];
    if (command?.type === "thread.activity.append") {
      expect(command.activity.tone).toBe("error");
      expect(command.activity.payload).toMatchObject({ output: "provider crashed" });
    }
  });

  it("treats an unreadable judge reply as an error, never as a match", async () => {
    const h = wire(["I am not sure about that."]);
    await createTrigger("none");
    const threadId = await h.background.summon({ commanderId: COMMANDER, title: "Summary", prompt: "write it" });
    await h.engine.handleOrchestrationEvent(assistantMessage(threadId, "m1", "result"));

    expect(h.activity[0]).toMatchObject({ resolution: "errored", escalated: true, shownInChat: true });
    expect(h.dispatched).toHaveLength(1);
  });

  it("shows a match in chat only in all mode", async () => {
    const h = wire(['{"matches": true}']);
    await createTrigger("all");
    const threadId = await h.background.summon({ commanderId: COMMANDER, title: "Summary", prompt: "write it" });
    await h.engine.handleOrchestrationEvent(assistantMessage(threadId, "m1", "- a\n- b\n- c"));

    expect(h.activity[0]).toMatchObject({ resolution: "matched", shownInChat: true });
    expect(h.dispatched).toHaveLength(1);
    const command = h.dispatched[0];
    if (command?.type === "thread.activity.append") {
      expect(command.activity.tone).toBe("info");
      expect(command.activity.summary).toContain("matched the request");
    }
  });
});
