import type { GitHubCiCheck, GitHubCiSnapshot } from "@sparky/contracts";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";
import { ciIssue, ciJobUrl, ciSummary, selectedCi } from "./checkSummary.ts";
import { PullRequestChecks } from "./PullRequestChecks.tsx";

const check: GitHubCiCheck = {
  kind: "run",
  id: 42,
  name: "<fixture>",
  appId: 12,
  jobId: 92,
  runId: 678,
  state: "queued",
};
const ci: GitHubCiSnapshot = {
  repository: "org/project",
  number: 12,
  headSha: "f".repeat(40),
  checkedAt: 1234,
  headIssue: null,
  suiteIssue: null,
  complete: true,
  runs: { expected: 1, inspected: 1, issue: null },
  statuses: { expected: 0, inspected: 0, issue: null },
  checks: [check],
};

describe("PR Checks row", () => {
  it("renders uncertain rules and a blocked log probe without claiming a cause", () => {
    const markup = renderToStaticMarkup(
      createElement(PullRequestChecks, {
        snapshot: {
          ...ci,
          diagnostics: {
            branch: "main",
            rulesIssue: "forbidden",
            classicIssue: null,
            logIssue: "not-found",
            logJobId: 92,
            contexts: [{ name: "deploy", appId: null, state: "missing" }],
          },
        },
        refreshing: false,
        stale: false,
        onRefresh: () => {},
        openExternal: () => {},
      }),
    );
    expect(markup).toContain("GitHub denied this request");
    expect(markup).toContain("No logs downloaded.");
    expect(markup).toContain("Not reported here.");
    expect(markup).toContain("test merge");
  });
  it("renders inspected coverage instead of a passing count after page truncation", () => {
    const snapshot = {
      ...ci,
      complete: false,
      runs: { expected: 101, inspected: 1, issue: "incomplete" as const },
    };
    const markup = renderToStaticMarkup(
      createElement(PullRequestChecks, {
        snapshot,
        refreshing: false,
        stale: false,
        onRefresh: () => {},
        openExternal: () => {},
      }),
    );
    expect(markup).toContain("Incomplete · 1 inspected");
    expect(markup).toContain("1 of 101 inspected");
    expect(markup).not.toContain("0 failing");
    expect(markup).toContain("&lt;fixture&gt;");
    expect(markup).toContain("Refresh checks");
  });
  it("distinguishes pending work from a successful result", () => {
    expect(ciSummary(ci, false)).toBe("1 check · 1 pending");
    expect(
      ciSummary({ ...ci, checks: [check, { ...check, id: 43, state: "failed" }] }, false),
    ).toBe("1 failing of 2 · 1 pending");
    expect(ciSummary({ ...ci, checks: [] }, false)).toBe("No reported checks");
  });
  it("never reuses check details after switching repository or pull request", () => {
    expect(selectedCi(ci, "other/project", 12)).toBeNull();
    expect(selectedCi(ci, "org/project", 13)).toBeNull();
    expect(selectedCi(ci, "org/project", 12)).toBe(ci);
    expect(ciSummary(ci, true)).toContain("unknown");
  });
  it("does not diagnose rate limiting or a hidden resource as invalid credentials", () => {
    expect(ciIssue("limited")).toContain("rate limited");
    expect(ciIssue("not-found")).toContain("not visible");
    expect(ciIssue("unavailable")).not.toContain("Reconnect");
    expect(ciIssue("auth")).toContain("Reconnect");
  });
  it("links failed checks by immutable IDs instead of provider supplied text", () => {
    expect(ciJobUrl(ci, check)).toBe("https://github.com/org/project/actions/runs/678/job/92");
    expect(ciJobUrl(ci, { ...check, runId: null })).toBe("https://github.com/org/project/runs/42");
  });
});
