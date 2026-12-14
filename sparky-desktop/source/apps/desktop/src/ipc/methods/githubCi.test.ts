import { describe, expect, it } from "vite-plus/test";
import { scanPullRequestChecks, type ReadGitHubCi } from "./githubCi.ts";

const ref = { repository: "owner/example", number: 23, headSha: "e".repeat(40) };
const commit = `/repos/owner/example/commits/${ref.headSha}`;
const original = {
  number: 23,
  head: { sha: ref.headSha },
  base: { repo: { full_name: ref.repository } },
};
const payload = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), init);
const run = (id: number, failed = false) => ({
  head_sha: ref.headSha,
  id,
  status: "completed",
  conclusion: failed ? "failure" : "success",
  name: "same matrix name",
  app: { id: 10, slug: "github-actions" },
  html_url: `https://github.com/owner/example/actions/runs/99/job/${id}`,
});
const status = (id: number, failed = false) => ({
  id,
  context: `report-${id}`,
  state: failed ? "error" : "success",
});

type Stub = (path: string, page: number) => Response | undefined;
function fixture(runs: number, statuses = 0, stub?: Stub) {
  const calls: string[] = [];
  const read: ReadGitHubCi = async (path, init) => {
    calls.push(path);
    if (init.redirect !== "manual") throw new Error("Never follow provider redirects");
    const url = new URL(path, "https://api.github.com");
    const page = Number(url.searchParams.get("page"));
    const response = stub?.(url.pathname, page);
    if (response) return response;
    if (url.pathname === "/repos/owner/example/pulls/23") return payload(original);
    if (url.pathname === `${commit}/check-suites`) return payload({ total_count: 1 });
    if (url.searchParams.get("per_page") !== "100" || page < 1)
      throw new Error("Unexpected pagination");
    const rows = (size: number, make: typeof run | typeof status) => {
      const start = (page - 1) * 100;
      return Array.from({ length: Math.max(0, Math.min(100, size - start)) }, (_, offset) => {
        const id = start + offset + 1;
        return make(id, id === size);
      });
    };
    if (url.pathname === `${commit}/check-runs` && url.searchParams.get("filter") === "latest")
      return payload({ total_count: runs, check_runs: rows(runs, run) });
    if (url.pathname === `${commit}/status`)
      return payload({
        total_count: statuses,
        sha: ref.headSha,
        state: statuses ? "failure" : "pending",
        statuses: rows(statuses, status),
      });
    throw new Error("Unexpected endpoint");
  };
  return { calls, scan: () => scanPullRequestChecks(read, ref, () => 1000) };
}

describe("GitHub CI pagination", () => {
  it.each([99, 100, 101, 250])(
    "finds a sole failure at check %i without counting names as identities",
    async (size) => {
      const fixtureRun = fixture(size);
      const result = await fixtureRun.scan();
      expect(result).toMatchObject({
        checksCount: size,
        failedChecksCount: 1,
        ci: {
          headSha: ref.headSha,
          checkedAt: 1000,
          complete: true,
          runs: { expected: size, inspected: size, issue: null },
        },
      });
      expect(result.ci.checks.at(-1)).toMatchObject({
        id: size,
        jobId: size,
        runId: 99,
        state: "failed",
      });
      expect(fixtureRun.calls.filter((x) => x.includes("/check-runs?"))).toHaveLength(
        Math.ceil(size / 100),
      );
      expect(fixtureRun.calls.at(-1)).toBe("/repos/owner/example/pulls/23");
    },
  );
  it("pages statuses separately and preserves distinct check and status IDs", async () => {
    const result = await fixture(101, 250).scan();
    expect(result).toMatchObject({
      checksCount: 351,
      failedChecksCount: 2,
      ci: {
        complete: true,
        statuses: { expected: 250, inspected: 250, issue: null },
        runs: { inspected: 101 },
      },
    });
  });
  it("keeps only unique inspected rows on an overlapping page", async () => {
    const result = await fixture(101, 0, (path, page) =>
      path.endsWith("/check-runs") && page === 2
        ? payload({ total_count: 101, check_runs: [run(100)] })
        : undefined,
    ).scan();
    expect(result).toMatchObject({
      checksCount: null,
      failedChecksCount: null,
      ci: {
        complete: false,
        runs: { expected: 101, inspected: 100, issue: "changed" },
      },
    });
  });
  it("never reports zero failures for an early end to the check list", async () => {
    const result = await fixture(101, 0, (path, page) =>
      path.endsWith("/check-runs") && page === 2
        ? payload({ total_count: 101, check_runs: [] })
        : undefined,
    ).scan();
    expect(result).toMatchObject({
      checksCount: null,
      failedChecksCount: null,
      ci: {
        complete: false,
        runs: { inspected: 100, issue: "incomplete" },
      },
    });
  });
  it("does not trust a success list contradicted by GitHub combined status", async () => {
    const result = await fixture(0, 1, (path) =>
      path.endsWith("/status")
        ? payload({ total_count: 1, sha: ref.headSha, state: "failure", statuses: [status(1)] })
        : undefined,
    ).scan();
    expect(result).toMatchObject({
      failedChecksCount: null,
      ci: { complete: false, statuses: { issue: "incomplete" } },
    });
  });
  it("rejects changing totals instead of stitching two builds together", async () => {
    const result = await fixture(105, 0, (path, page) =>
      path.endsWith("/check-runs") && page === 2
        ? payload({ total_count: 101, check_runs: [run(101)] })
        : undefined,
    ).scan();
    expect(result).toMatchObject({
      failedChecksCount: null,
      ci: { complete: false, runs: { issue: "changed", inspected: 100 } },
    });
  });
  it("surfaces the check suite ceiling even when visible rows fit on one page", async () => {
    const result = await fixture(0, 0, (path) =>
      path.endsWith("/check-suites") ? payload({ total_count: 1001 }) : undefined,
    ).scan();
    expect(result).toMatchObject({
      checksCount: null,
      failedChecksCount: null,
      ci: { complete: false, suiteIssue: "limit" },
    });
  });
  it("caps unbounded requests and marks the uninspected tail", async () => {
    const scanned = fixture(1001);
    expect(await scanned.scan()).toMatchObject({
      checksCount: null,
      failedChecksCount: null,
      ci: {
        complete: false,
        runs: { issue: "limit", expected: 1001, inspected: 1000 },
      },
    });
    expect(scanned.calls.filter((x) => x.includes("/check-runs?"))).toHaveLength(10);
  });
  it("keeps partial coverage without leaking rate limit response text", async () => {
    const result = await fixture(1, 101, (path, page) =>
      path.endsWith("/status") && page === 2
        ? payload(
            { message: "private error detail" },
            { status: 403, headers: { "X-RateLimit-Remaining": "0" } },
          )
        : undefined,
    ).scan();
    expect(result).toMatchObject({
      checksCount: null,
      failedChecksCount: null,
      ci: {
        complete: false,
        runs: { issue: null },
        statuses: { issue: "limited", inspected: 100 },
      },
    });
    expect(JSON.stringify(result)).not.toContain("private error");
  });
  it("rejects a different repository on head revalidation", async () => {
    const result = await fixture(0, 0, (path) =>
      path.endsWith("/pulls/23")
        ? payload({ ...original, base: { repo: { full_name: "other/example" } } })
        : undefined,
    ).scan();
    expect(result).toMatchObject({
      checksCount: null,
      failedChecksCount: null,
      ci: { headIssue: "changed", complete: false },
    });
  });
  it("does not pass through provider text or arbitrary job URLs", async () => {
    const result = await fixture(1, 0, (path) =>
      path.endsWith("/check-runs")
        ? payload({
            total_count: 1,
            check_runs: [
              {
                ...run(1),
                name: "deploy\nsecret:private-data",
                html_url: "https://github.com/other/example/actions/runs/99/job/1",
                output: { summary: "private-log" },
                details_url: "https://example.com/owner/example/actions/runs/99/job/2",
              },
            ],
          })
        : undefined,
    ).scan();
    expect(result.ci.checks[0]).toMatchObject({
      name: "deploy [redacted]",
      jobId: null,
      runId: null,
    });
    expect(JSON.stringify(result)).not.toContain("private-");
  });
  it("keeps queued jobs pending and action required visible as a failure", async () => {
    const result = await fixture(2, 0, (path) =>
      path.endsWith("/check-runs")
        ? payload({
            total_count: 2,
            check_runs: [
              { ...run(1), status: "queued", conclusion: null },
              { ...run(2), conclusion: "action_required" },
            ],
          })
        : undefined,
    ).scan();
    expect(result.failedChecksCount).toBe(1);
    expect(result.ci.checks.map((c) => c.state)).toEqual(["queued", "action_required"]);
  });
  it.each([
    { total_count: -1, check_runs: [] },
    { total_count: 1, check_runs: [null] },
    { total_count: 1, check_runs: [{ ...run(1), conclusion: "unknown" }] },
    { total_count: 1, check_runs: [{ ...run(1), head_sha: "0".repeat(40) }] },
    { total_count: 1, check_runs: [{ ...run(1), id: undefined }] },
    { total_count: 0, check_runs: [run(1)] },
    { check_runs: [] },
  ])("rejects malformed check metadata %#", async (bad) => {
    const result = await fixture(1, 0, (path) =>
      path.endsWith("/check-runs") ? payload(bad) : undefined,
    ).scan();
    expect(result).toMatchObject({
      checksCount: null,
      failedChecksCount: null,
      ci: { complete: false, runs: { issue: "invalid" } },
    });
  });
});
