import type { GitHubCiCheck, GitHubCiIssue, GitHubCiSnapshot } from "@sparky/contracts";

type Coverage = GitHubCiSnapshot["runs"];
type Outcome = GitHubCiCheck["state"];
type Page = { value: unknown; hasNext: boolean } | { issue: GitHubCiIssue };
export type ReadGitHubCi = (path: string, init: RequestInit) => Promise<Response>;
export type PullRef = { repository: string; number: number; headSha: string };

const PAGE_SIZE = 100;
const PAGE_LIMIT = 10;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function ciHttpIssue(response: Response): GitHubCiIssue {
  if (response.status === 401) return "auth";
  if (
    response.status === 429 ||
    (response.status === 403 &&
      (response.headers.get("X-RateLimit-Remaining") === "0" ||
        response.headers.has("Retry-After")))
  )
    return "limited";
  if (response.status === 403) return "forbidden";
  if (response.status === 404) return "not-found";
  return "unavailable";
}

export async function readCiPage(read: ReadGitHubCi, path: string): Promise<Page> {
  try {
    const response = await read(path, { redirect: "manual" });
    if (response.status !== 200) {
      await response.body?.cancel().catch(() => undefined);
      return { issue: ciHttpIssue(response) };
    }
    const hasNext = /\brel\s*=\s*"?next\b/i.test(response.headers.get("link") ?? "");
    return { value: await response.json(), hasNext };
  } catch (cause) {
    return { issue: cause instanceof SyntaxError ? "invalid" : "unavailable" };
  }
}

export function safeCheckName(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 512 || !raw.trim()) return null;
  // Don't turn untrusted context names into terminal commands or source instructions.
  return raw
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .replace(/\b(?:gh[opsur]_|github_pat_|sk-)[\w-]+/gi, "[redacted]")
    .replace(/\b(?:bearer\s+|(?:token|secret|password)\s*[:=]\s*)\S+/gi, "[redacted]");
}

function runState(row: Record<string, unknown>): Outcome | null {
  if (row.status !== "completed") {
    if (row.conclusion !== null) return null;
    switch (row.status) {
      case "requested":
      case "pending":
      case "in_progress":
        return "pending";
      case "queued":
        return "queued";
      case "waiting":
        return "waiting";
      default:
        return null;
    }
  }
  switch (row.conclusion) {
    case "success":
      return "passed";
    case "failure":
    case "startup_failure":
    case "stale":
    case "timed_out":
      return "failed";
    case "action_required":
    case "cancelled":
    case "neutral":
    case "skipped":
      return row.conclusion;
    default:
      return null;
  }
}

function statusState(value: unknown): Outcome | null {
  switch (value) {
    case "success":
      return "passed";
    case "error":
    case "failure":
      return "failed";
    case "pending":
      return "pending";
    default:
      return null;
  }
}

// A check's details_url is provider-controlled. Only parse numeric IDs from GitHub's
// own job path, never forward that URL to the renderer or use it for authenticated calls.
function jobIds(
  repository: string,
  row: Record<string, unknown>,
): { runId: number | null; jobId: number | null } {
  if (isRecord(row.app) && row.app.slug === "github-actions") {
    for (const raw of [row.html_url, row.details_url]) {
      const match =
        typeof raw === "string" &&
        /^https:\/\/github\.com\/([^/]+\/[^/]+)\/actions\/runs\/(\d+)\/job\/(\d+)(?:[?#].*)?$/i.exec(
          raw,
        );
      if (
        match &&
        match[1]?.toLowerCase() === repository.toLowerCase() &&
        isId(Number(match[2])) &&
        isId(Number(match[3]))
      )
        return { runId: Number(match[2]), jobId: Number(match[3]) };
    }
  }
  return { runId: null, jobId: null };
}

function parseCheck(row: unknown, kind: GitHubCiCheck["kind"], ref: PullRef): GitHubCiCheck | null {
  if (!isRecord(row) || !isId(row.id)) return null;
  if (kind === "run" && row.head_sha !== ref.headSha) return null;
  const name = safeCheckName(kind === "run" ? row.name : row.context);
  const state = kind === "run" ? runState(row) : statusState(row.state);
  if (!name || !state) return null;
  const appId = kind === "run" && isRecord(row.app) && isId(row.app.id) ? row.app.id : null;
  return {
    kind,
    id: row.id,
    name,
    appId,
    state,
    ...(kind === "run" ? jobIds(ref.repository, row) : { runId: null, jobId: null }),
  };
}

export function failedCheck(check: GitHubCiCheck): boolean {
  return (
    check.state === "failed" || check.state === "cancelled" || check.state === "action_required"
  );
}

async function collect(
  read: ReadGitHubCi,
  ref: PullRef,
  kind: GitHubCiCheck["kind"],
  path: string,
) {
  const checks: GitHubCiCheck[] = [];
  const ids = new Set<number>();
  const contexts = new Set<string>();
  let expected: number | null = null;
  let combined: unknown;
  const finish = (
    issue: GitHubCiIssue | null,
  ): { checks: GitHubCiCheck[]; coverage: Coverage } => ({
    checks,
    coverage: { inspected: checks.length, expected, issue },
  });
  // Ask GitHub for the applicable attempt, not all historical reruns. Two matrix
  // jobs may have identical names; only provider-issued IDs identify check runs.
  const query = kind === "run" ? "check-runs?filter=latest&" : "status?";
  for (let page = 1; page <= PAGE_LIMIT; page += 1) {
    const result = await readCiPage(read, `${path}/${query}per_page=${PAGE_SIZE}&page=${page}`);
    if ("issue" in result) return finish(result.issue);
    const { value } = result;
    if (!isRecord(value)) return finish("invalid");
    const count = value.total_count;
    const rows = kind === "run" ? value.check_runs : value.statuses;
    if (
      typeof count !== "number" ||
      !Number.isSafeInteger(count) ||
      count < 0 ||
      !Array.isArray(rows) ||
      rows.length > PAGE_SIZE
    )
      return finish("invalid");
    if (expected !== null && expected !== count) return finish("changed");
    expected = count;
    if (kind === "status") {
      if (value.sha !== ref.headSha || (page > 1 && combined !== value.state))
        return finish("changed");
      combined = value.state;
    }
    for (const row of rows) {
      const parsed = parseCheck(row, kind, ref);
      if (!parsed) return finish("invalid");
      if (ids.has(parsed.id) || (kind === "status" && contexts.has(parsed.name.toLowerCase())))
        return finish("changed");
      if (checks.length >= expected) return finish("invalid");
      ids.add(parsed.id);
      if (kind === "status") contexts.add(parsed.name.toLowerCase());
      checks.push(parsed);
    }
    if (checks.length === expected) {
      if (result.hasNext) return finish("incomplete");
      if (kind === "status") {
        const actual = checks.some(failedCheck)
          ? "failure"
          : !checks.length || checks.some((c) => c.state === "pending")
            ? "pending"
            : "success";
        if (actual !== combined) return finish("incomplete");
      }
      return finish(null);
    }
    if (rows.length < PAGE_SIZE) return finish("incomplete");
  }
  return finish("limit");
}

async function inspectSuiteLimit(read: ReadGitHubCi, path: string): Promise<GitHubCiIssue | null> {
  // GitHub silently limits the check-runs endpoint to the latest 1,000 suites.
  // Even one omitted suite could contain a failed job.
  const page = await readCiPage(read, `${path}/check-suites?per_page=1`);
  if ("issue" in page) return page.issue;
  if (!isRecord(page.value)) return "invalid";
  const count = page.value.total_count;
  if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) return "invalid";
  return count > 1000 ? "limit" : null;
}

export function matchesPull(value: unknown, ref: PullRef): boolean {
  if (
    !isRecord(value) ||
    value.number !== ref.number ||
    !isRecord(value.head) ||
    value.head.sha !== ref.headSha
  )
    return false;
  const repo = isRecord(value.base) && isRecord(value.base.repo) ? value.base.repo.full_name : null;
  return typeof repo === "string" && repo.toLowerCase() === ref.repository.toLowerCase();
}

export async function scanPullRequestChecks(read: ReadGitHubCi, ref: PullRef, now: () => number) {
  const path = `/repos/${ref.repository}/commits/${ref.headSha}`;
  const [runs, statuses, suiteIssue] = await Promise.all([
    collect(read, ref, "run", path),
    collect(read, ref, "status", path),
    inspectSuiteLimit(read, path),
  ]);
  const head = await readCiPage(read, `/repos/${ref.repository}/pulls/${ref.number}`);
  const headIssue = "issue" in head ? head.issue : matchesPull(head.value, ref) ? null : "changed";
  const complete = !runs.coverage.issue && !statuses.coverage.issue && !suiteIssue && !headIssue;
  const checks = [...runs.checks, ...statuses.checks];
  const ci: GitHubCiSnapshot = {
    ...ref,
    checkedAt: now(),
    headIssue,
    suiteIssue,
    complete,
    runs: runs.coverage,
    statuses: statuses.coverage,
    checks,
  };
  return {
    ci,
    checksCount: complete ? checks.length : null,
    failedChecksCount: complete ? checks.filter(failedCheck).length : null,
  };
}
