import { describe, expect, it } from "vite-plus/test";

import {
  makeTriggerRunner,
  type ThreadFinishedEvent,
  type Trigger,
  type TriggerActivityEntry,
  type TriggerRunnerPorts,
} from "./triggerRunner.ts";
import {
  MAX_SILENT_RETRIES,
  decideAfterFinish,
  shouldShowInChat,
  type TriggerDisplayMode,
} from "./triggerPolicy.ts";

const baseTrigger: Trigger = {
  id: "t1",
  commanderId: "cmd",
  name: "Report check",
  goal: "a summary with three bullet points",
  threadId: null,
  displayMode: "all",
  enabled: true,
};

const finished = (overrides: Partial<ThreadFinishedEvent> = {}): ThreadFinishedEvent => ({
  threadId: "bg-1",
  output: "some output",
  errored: false,
  commanderId: "cmd",
  ...overrides,
});

function harness(options: {
  trigger?: Partial<Trigger>;
  matches?: boolean[];
  judgeThrows?: boolean;
}) {
  const activity: TriggerActivityEntry[] = [];
  const chat: Array<{ resolution: string; output: string }> = [];
  const followUps: number[] = [];
  const inbox: string[] = [];
  const verdicts = [...(options.matches ?? [])];
  const trigger: Trigger = { ...baseTrigger, ...options.trigger };

  const ports: TriggerRunnerPorts = {
    findTriggers: async () => [trigger],
    judgeOutput: async () => {
      if (options.judgeThrows) throw new Error("judge unavailable");
      return { matchesGoal: verdicts.shift() ?? false };
    },
    sendFollowUp: async ({ attempt }) => {
      followUps.push(attempt);
    },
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
  };
  return { runner: makeTriggerRunner(ports), activity, chat, followUps, inbox };
}

describe("decideAfterFinish", () => {
  it("records a matching output", () => {
    expect(decideAfterFinish({ threadErrored: false, matchesGoal: true, retriesUsed: 0 })).toEqual({
      kind: "record",
    });
  });

  it("retries silently up to the limit, then escalates", () => {
    expect(MAX_SILENT_RETRIES).toBe(3);
    expect(decideAfterFinish({ threadErrored: false, matchesGoal: false, retriesUsed: 0 })).toEqual({
      kind: "retry",
      attempt: 1,
    });
    expect(decideAfterFinish({ threadErrored: false, matchesGoal: false, retriesUsed: 2 })).toEqual({
      kind: "retry",
      attempt: 3,
    });
    expect(decideAfterFinish({ threadErrored: false, matchesGoal: false, retriesUsed: 3 })).toEqual({
      kind: "escalate",
      reason: "retries-exhausted",
    });
  });

  it("escalates a thread error immediately, without retrying", () => {
    expect(decideAfterFinish({ threadErrored: true, matchesGoal: true, retriesUsed: 0 })).toEqual({
      kind: "escalate",
      reason: "thread-error",
    });
  });
});

describe("shouldShowInChat", () => {
  const cases: Array<[TriggerDisplayMode, string, boolean]> = [
    ["all", "matched", true],
    ["all", "failed", true],
    ["all", "errored", true],
    ["failures", "matched", false],
    ["failures", "failed", true],
    ["failures", "errored", true],
    ["none", "matched", false],
    ["none", "failed", false],
    ["none", "errored", true],
  ];
  for (const [mode, resolution, expected] of cases) {
    it(`mode=${mode} resolution=${resolution} -> ${expected}`, () => {
      expect(shouldShowInChat(mode, resolution as "matched" | "failed" | "errored")).toBe(expected);
    });
  }
});

describe("makeTriggerRunner", () => {
  it("logs a match silently in show-nothing mode", async () => {
    const { runner, activity, chat, followUps, inbox } = harness({
      trigger: { displayMode: "none" },
      matches: [true],
    });
    await runner.handleThreadFinished(finished());
    expect(followUps).toEqual([]);
    expect(chat).toEqual([]);
    expect(activity).toHaveLength(1);
    expect(activity[0]).toMatchObject({
      resolution: "matched",
      silentRetries: 0,
      escalated: false,
      shownInChat: false,
    });
    // Every terminal outcome reaches the Commander's inbox, even when chat stays silent.
    expect(inbox).toHaveLength(1);
  });

  it("retries silently and records the retry count when a later attempt matches", async () => {
    const { runner, activity, chat, followUps } = harness({
      matches: [false, false, true],
    });
    await runner.handleThreadFinished(finished());
    await runner.handleThreadFinished(finished());
    await runner.handleThreadFinished(finished());
    expect(followUps).toEqual([1, 2]);
    expect(chat).toHaveLength(1);
    expect(activity[0]).toMatchObject({ resolution: "matched", silentRetries: 2 });
  });

  it("escalates after three failed retries, shown in all mode", async () => {
    const { runner, activity, chat, followUps } = harness({
      matches: [false, false, false, false],
    });
    for (let i = 0; i < 4; i++) {
      await runner.handleThreadFinished(finished());
    }
    expect(followUps).toEqual([1, 2, 3]);
    expect(activity).toHaveLength(1);
    expect(activity[0]).toMatchObject({
      resolution: "failed",
      silentRetries: 3,
      escalated: true,
      shownInChat: true,
    });
    expect(chat).toHaveLength(1);
  });

  it("hides retry-exhausted failures in show-nothing mode but still logs them", async () => {
    const { runner, activity, chat } = harness({
      trigger: { displayMode: "none" },
      matches: [false, false, false, false],
    });
    for (let i = 0; i < 4; i++) {
      await runner.handleThreadFinished(finished());
    }
    expect(chat).toEqual([]);
    expect(activity[0]).toMatchObject({ escalated: true, shownInChat: false });
  });

  it("always shows a thread error, even in show-nothing mode, and does not retry", async () => {
    const { runner, activity, chat, followUps } = harness({
      trigger: { displayMode: "none" },
    });
    await runner.handleThreadFinished(finished({ errored: true }));
    expect(followUps).toEqual([]);
    expect(chat).toHaveLength(1);
    expect(chat[0]?.resolution).toBe("errored");
    expect(activity[0]).toMatchObject({ resolution: "errored", shownInChat: true });
  });

  it("skips disabled triggers", async () => {
    const { runner, activity } = harness({ trigger: { enabled: false }, matches: [true] });
    await runner.handleThreadFinished(finished());
    expect(activity).toEqual([]);
  });

  it("isolates a failing judge: logs an errored escalation instead of throwing", async () => {
    const { runner, activity, chat } = harness({ judgeThrows: true });
    await expect(runner.handleThreadFinished(finished())).resolves.toBeUndefined();
    expect(activity[0]).toMatchObject({ resolution: "errored", escalated: true });
    expect(chat[0]?.output).toBe("judge unavailable");
  });
});
