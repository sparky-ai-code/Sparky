import { describe, expect, it } from "vite-plus/test";
import { buildActivityRows } from "@sparky/shared/commanderActivityView";
import { toCommanderActivityEntry } from "../commanderAutomation.ts";
import { MAX_JUDGED_OUTPUT_CHARS, makeOutputJudge, parseJudgeVerdict } from "../outputJudge.ts";
import {
  makeTriggerRunner,
  type ThreadFinishedEvent,
  type TriggerActivityEntry,
} from "../triggerRunner.ts";
import { runWith } from "./fixtures.ts";
import type { TriggerEvidence } from "./audit.ts";

async function finish(reply: string, extra: Partial<ThreadFinishedEvent> = {}) {
  const rows: TriggerActivityEntry[] = [];
  const inbox: string[] = [];
  let retries = 0;
  const runner = makeTriggerRunner({
    findTriggers: async () => [
      {
        id: "goal",
        commanderId: "owner",
        name: "Billing",
        goal: "Check billing",
        threadId: "worker",
        displayMode: "none",
        enabled: true,
      },
    ],
    judgeOutput: makeOutputJudge(async () => reply),
    sendFollowUp: async () => {
      retries++;
    },
    appendActivity: async (entry) => {
      rows.push(entry);
    },
    reportToInbox: async ({ message }) => {
      inbox.push(message);
    },
    showInChat: async () => undefined,
    now: () => "2026-12-14T10:00:00Z",
  });
  for (let i = 0; i < 4 && !rows.length; i++) {
    await runner.handleThreadFinished({
      commanderId: "owner",
      threadId: "worker",
      output: "All tests passed.",
      errored: false,
      ...extra,
    });
  }
  const activity = rows.map((entry) => ({
    ...toCommanderActivityEntry(entry),
    id: "audit",
    recordedAt: entry.finishedAt,
  }));
  return { row: buildActivityRows(activity)[0], inbox, retries };
}

describe("Commander activity audit", () => {
  it("shows the summary limit and lack of independent proof after a matching verdict", async () => {
    const result = await finish('{"matches":true}', {
      output: "x".repeat(MAX_JUDGED_OUTPUT_CHARS + 82),
    });
    expect(result.row?.matched).toBe(true);
    expect(result.row?.note).toContain("82 characters omitted");
    expect(result.row?.note).toContain("No independent checks linked");
    expect(result.inbox[0]).toContain(result.row?.note);
    expect(result.retries).toBe(0);
  });

  it("keeps evaluator errors distinct from worker failures and true mismatches", async () => {
    const invalid = await finish("unknown response");
    expect(invalid.row?.matched).toBeNull();
    expect(invalid.row?.note).toContain("evaluator error");
    expect(invalid.retries).toBe(0);
    const failed = await finish("unreachable", { errored: true });
    expect(failed.row?.note).toContain("No evaluation ran");
    const mismatch = await finish('{"matches":false,"reason":"incomplete"}');
    expect(mismatch.row?.matched).toBe(false);
    expect(mismatch.row?.note).toContain("some requested work is missing");
    expect(mismatch.retries).toBe(3);
  });

  it("never serializes arbitrary explanations from the evaluator", () => {
    expect(parseJudgeVerdict('{"matches":false,"reason":"private text"}')).toEqual({
      matchesGoal: false,
    });
    expect(parseJudgeVerdict('{"matches":true,"reason":"contradiction"}')).toEqual({
      matchesGoal: true,
    });
  });

  it("counts only linked checks for the triggering worker and goal", async () => {
    const current = {
      revision: "HEAD",
      configuration: "version-1",
      inputs: { accounting: "input-v1" },
    };
    const run = runWith("passed");
    const item: TriggerEvidence = {
      triggerId: "goal",
      requirement: {
        workerId: "worker",
        id: "invoice",
        eventId: "test-1",
        dependencies: ["accounting"],
        check: { scope: run.scope, selector: run.selector },
        claimedPassed: true,
      },
      observation: {
        workerId: "worker",
        requirementId: "invoice",
        eventId: "test-1",
        start: current,
        end: current,
        kind: "vitest",
        run,
      },
      current,
    };
    const result = await finish('{"matches":true}', {
      evidence: [
        item,
        { ...item, triggerId: "other-goal" },
        { ...item, requirement: { ...item.requirement, workerId: "other-worker" } },
        { ...item, requirement: { ...item.requirement, id: "forecast" } },
      ],
    });
    expect(result.row?.note).toContain("Verified 1/2: 1 not checked, 1 unsupported.");
  });
});
