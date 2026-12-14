import type { GitHubCiCheck, GitHubCiSnapshot } from "@sparky/contracts";
import { describe, it, expect } from "vite-plus/test";
import { inspectCi } from "./githubCiDiagnostics.ts";
import type { ReadGitHubCi } from "./githubCi.ts";

const base = "/repos/t/p";
const branch = "release/next";
const sample: GitHubCiCheck = {
  kind: "run",
  id: 11,
  name: "build",
  appId: 77,
  state: "failed",
  runId: 55,
  jobId: 91,
};
const snapshot: GitHubCiSnapshot = {
  repository: "t/p",
  number: 4,
  headSha: "f".repeat(40),
  checkedAt: 2,
  headIssue: null,
  suiteIssue: null,
  runs: { inspected: 1, expected: 1, issue: null },
  statuses: { inspected: 0, expected: 0, issue: null },
  checks: [sample],
  complete: true,
};
const pull = {
  number: 4,
  head: { sha: snapshot.headSha },
  base: { repo: { full_name: "t/p" }, ref: branch },
};
const ok = (body: unknown) => new Response(JSON.stringify(body));
const rule = (contexts: string[]) => [
  {
    type: "required_status_checks",
    parameters: {
      required_status_checks: contexts.map((context) => ({ context, integration_id: 77 })),
    },
  },
];
const fixture = (override?: (path: string) => Response | undefined) => {
  const calls: { path: string; init: RequestInit }[] = [];
  const read: ReadGitHubCi = async (path, init) => {
    calls.push({ path, init });
    const response = override?.(path);
    if (response) return response;
    if (path === `${base}/pulls/4`) return ok(pull);
    if (path === `${base}/actions/jobs/91/logs`)
      return new Response(null, {
        status: 302,
        headers: { Location: "https://example.invalid/private-url" },
      });
    if (path === `${base}/rules/branches/release%2Fnext?per_page=100&page=1`)
      return ok(rule(["build", "deleted-workflow"]));
    if (path === `${base}/branches/release%2Fnext/protection/required_status_checks`)
      return ok({ checks: [{ context: "build", app_id: 77 }] });
    throw new Error("Unexpected request");
  };
  return { calls, inspect: (ci = snapshot) => inspectCi(read, ci, branch) };
};

describe("CI inspection on request", () => {
  it("reports missing contexts without assuming a deleted or filtered workflow", async () => {
    const result = await fixture().inspect();
    expect(result?.contexts).toEqual([
      { name: "build", appId: 77, state: "failed" },
      { name: "deleted-workflow", appId: 77, state: "missing" },
    ]);
  });
  it("does not infer missing requirements from a truncated scan", async () => {
    const result = await fixture().inspect({ ...snapshot, complete: false });
    expect(result?.contexts[1]?.state).toBe("unknown");
  });
  it("keeps unknown rules separate from readable classic protection", async () => {
    const result = await fixture((path) =>
      path.includes("/rules/") ? new Response(null, { status: 403 }) : undefined,
    ).inspect();
    expect(result).toMatchObject({
      rulesIssue: "forbidden",
      classicIssue: null,
      contexts: [{ name: "build", state: "failed" }],
    });
  });
  it("identifies an unexpected provider without accepting a same-name job", async () => {
    const result = await fixture().inspect({
      ...snapshot,
      checks: [{ ...sample, state: "passed", appId: 99 }],
    });
    expect(result?.contexts[0]?.state).toBe("other-app");
  });
  it("keeps denied logs separate from readable checks and policy", async () => {
    const result = await fixture((path) =>
      path.endsWith("/logs") ? new Response("private error", { status: 403 }) : undefined,
    ).inspect();
    expect(result).toMatchObject({
      logJobId: 91,
      logIssue: "forbidden",
      rulesIssue: null,
      classicIssue: null,
    });
    expect(JSON.stringify(result)).not.toContain("private error");
  });
  it("never follows a signed job log URL or issues a write", async () => {
    const probe = fixture();
    const result = await probe.inspect();
    expect(result).toMatchObject({ logJobId: 91, logIssue: null });
    expect(probe.calls).toHaveLength(4);
    expect(
      probe.calls.every(
        ({ path, init }) =>
          path.startsWith(base + "/") && init.redirect === "manual" && !init.method,
      ),
    ).toBe(true);
    expect(JSON.stringify(result)).not.toContain("private-url");
  });
  it("does not probe unfinished jobs and explains queue or approval states separately", async () => {
    const probe = fixture();
    const result = await probe.inspect({ ...snapshot, checks: [{ ...sample, state: "queued" }] });
    expect(probe.calls.some(({ path }) => path.endsWith("/logs"))).toBe(false);
    expect(result?.contexts[0]?.state).toBe("queued");
    const approval = await probe.inspect({
      ...snapshot,
      checks: [{ ...sample, state: "action_required" }],
    });
    expect(approval?.contexts[0]?.state).toBe("action");
  });
  it("drops policy evidence if the target branch changes during the probe", async () => {
    const result = await fixture((path) =>
      path.endsWith("/pulls/4") ? ok({ ...pull, base: { ...pull.base, ref: "other" } }) : undefined,
    ).inspect();
    expect(result).toBeNull();
  });
});
