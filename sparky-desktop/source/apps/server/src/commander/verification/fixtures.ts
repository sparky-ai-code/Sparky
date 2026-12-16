/** Small JSON reporter fixture, independent of the implementation's classification. */
export function runWith(...statuses: ("passed" | "failed" | "pending" | "todo")[]) {
  const failed = statuses.includes("failed");
  return {
    scope: "suite" as const,
    selector: "packages/accounting",
    runnerExitCode: failed ? 1 : 0,
    truncated: false,
    report: {
      success: !failed,
      numTotalTests: statuses.length,
      numPassedTests: statuses.filter((s) => s === "passed").length,
      numFailedTests: statuses.filter((s) => s === "failed").length,
      numPendingTests: statuses.filter((s) => s === "pending").length,
      numTodoTests: statuses.filter((s) => s === "todo").length,
      numFailedTestSuites: failed ? 1 : 0,
      testResults: [
        {
          status: failed ? "failed" : "passed",
          assertionResults: statuses.map((status, i) => ({ status, fullName: "case " + i })),
        },
      ],
    },
  };
}
