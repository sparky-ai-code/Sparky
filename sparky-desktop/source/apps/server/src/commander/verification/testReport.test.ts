import { describe, expect, it } from "vite-plus/test";
import { runWith } from "./fixtures.ts";
import { readTestRun } from "./testReport.ts";

describe("native test reports", () => {
  it("distinguishes no collection from all skipped and partial runs", () => {
    expect(readTestRun(runWith()).state).toBe("empty");
    expect(readTestRun(runWith("pending", "todo")).state).toBe("all-skipped");
    expect(readTestRun(runWith("passed", "pending", "todo"))).toMatchObject({
      state: "partial",
      counts: { selected: 3, executed: 1, failed: 0, skipped: 2 },
    });
  });

  it("does not upgrade a targeted run to a suite pass", () => {
    const run = runWith("passed");
    expect(readTestRun({ ...run, scope: "selection", selector: "invoice.test.ts" })).toMatchObject({
      state: "targeted",
      selector: "invoice.test.ts",
      counts: { executed: 1 },
    });
    expect(readTestRun(run).state).toBe("passed");
    const filtered = { ...runWith("passed", "pending"), scope: "selection" as const };
    expect(readTestRun({ ...filtered, selector: "case 0" })).toMatchObject({
      state: "targeted",
      counts: { selected: 1, executed: 1, skipped: 0 },
    });
    expect(readTestRun({ ...filtered, selector: "case 1" }).state).toBe("partial");
  });

  it("retains native failures when an output filter exits successfully", () => {
    const filtered = { ...runWith("passed", "failed"), shellExitCode: 0 };
    expect(readTestRun(filtered)).toMatchObject({
      state: "failed",
      counts: { selected: 2, executed: 2, failed: 1, skipped: 0 },
    });
    expect(readTestRun({ ...runWith("passed"), runnerExitCode: 1 }).state).toBe("failed");
  });

  it("rejects missing status, truncated data, shell text and inconsistent totals", () => {
    const run = runWith("passed");
    expect(readTestRun({ ...run, runnerExitCode: null }).state).toBe("unknown");
    expect(readTestRun({ ...run, truncated: true }).state).toBe("truncated");
    for (const report of [null, "1 test passed", { ...run.report, numTotalTests: 4 }]) {
      expect(readTestRun({ ...run, report }).state).toBe("unknown");
    }
  });
});
