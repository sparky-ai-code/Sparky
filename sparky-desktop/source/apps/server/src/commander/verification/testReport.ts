/** Only native runner metadata counts. Neither a shell's exit status nor chat text is a report. */
export interface TestRun {
  readonly scope: "suite" | "selection";
  /** Exact project/selection observed by the host, not a label extracted from output. */
  readonly selector: string;
  readonly runnerExitCode: number | null;
  readonly truncated: boolean;
  /** Vitest JSON reporter output, also emitted by vp test run --reporter=json. */
  readonly report: unknown;
}

export interface RunCounts {
  readonly selected: number;
  readonly executed: number;
  readonly failed: number;
  readonly skipped: number;
}

export interface TestResult {
  readonly state:
    | "passed"
    | "targeted"
    | "failed"
    | "empty"
    | "all-skipped"
    | "partial"
    | "truncated"
    | "unknown";
  readonly counts: RunCounts | null;
  readonly selector: string;
  readonly scope: TestRun["scope"];
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Cross-check totals against individual assertions. An absent or inconsistent report fails closed. */
export function readTestRun(run: TestRun): TestResult {
  const { report, runnerExitCode: code, scope, selector } = run;
  const result = (state: TestResult["state"], counts: RunCounts | null = null): TestResult => ({
    state,
    counts,
    scope,
    selector,
  });
  if (run.truncated) return result("truncated");
  if (
    run.truncated !== false ||
    (scope !== "suite" && scope !== "selection") ||
    typeof selector !== "string" ||
    !selector.trim() ||
    !record(report) ||
    !Array.isArray(report.testResults) ||
    typeof report.success !== "boolean"
  )
    return result("unknown");
  let passed = 0;
  let failed = 0;
  let pending = 0;
  let todo = 0;
  let failedFile = false;
  let namedMatches = 0;
  let namedPasses = 0;
  for (const file of report.testResults) {
    if (!record(file) || !Array.isArray(file.assertionResults)) return result("unknown");
    if (file.status === "failed") failedFile = true;
    else if (file.status !== "passed" && file.status !== "pending" && file.status !== "skipped") {
      return result("unknown");
    }
    for (const test of file.assertionResults) {
      if (!record(test)) return result("unknown");
      if (scope === "selection" && test.fullName === selector) {
        namedMatches++;
        if (test.status === "passed") namedPasses++;
      }
      switch (test.status) {
        case "passed":
          if (file.status !== "passed" && file.status !== "failed") return result("unknown");
          passed++;
          break;
        case "failed":
          failed++;
          break;
        case "pending":
        case "skipped":
          pending++;
          break;
        case "todo":
          todo++;
          break;
        default:
          return result("unknown");
      }
    }
  }
  const executed = passed + failed;
  const skipped = pending + todo;
  const selected = executed + skipped;
  const counts = { selected, executed, failed, skipped };
  if (
    report.numTotalTests !== selected ||
    report.numPassedTests !== passed ||
    report.numFailedTests !== failed ||
    report.numPendingTests !== pending ||
    report.numTodoTests !== todo
  )
    return result("unknown");
  if (failedFile || failed > 0 || !report.success || report.numFailedTestSuites !== 0) {
    return result("failed", counts);
  }
  if (selected === 0) return result("empty", counts);
  if (executed === 0) return result("all-skipped", counts);
  if (code === null || !Number.isSafeInteger(code)) return result("unknown", counts);
  if (code !== 0) return result("failed", counts);
  // A -t filter leaves the other cases in the report as skipped. Only grant the
  // named check credit when all its exact occurrences ran, without any other execution.
  if (namedMatches > 0 && namedMatches === namedPasses && namedPasses === executed) {
    return result("targeted", { selected: namedMatches, executed, failed, skipped: 0 });
  }
  if (skipped > 0) return result("partial", counts);
  return result(scope === "suite" ? "passed" : "targeted", counts);
}
