import type { GitHubCiCheck, GitHubCiIssue, GitHubCiSnapshot } from "@sparky/contracts";

const issues: Record<GitHubCiIssue, string> = {
  auth: "GitHub rejected authentication. Reconnect and retry.",
  forbidden: "GitHub denied this request. Check repository access.",
  "not-found": "Not found or not visible to this account.",
  limited: "GitHub rate limited this request. Retry later.",
  unavailable: "Service unavailable. Retry when connected.",
  invalid: "Unexpected response. Coverage is unknown.",
  incomplete: "Some results are missing or inconsistent.",
  changed: "The revision, repository or result set changed. Refresh.",
  limit: "Scan limit reached. More results may exist on GitHub.",
};

export function ciIssue(issue: GitHubCiIssue | null): string {
  return issue ? issues[issue] : "Visible";
}

export function ciCoverage({ inspected, expected, issue }: GitHubCiSnapshot["runs"]): string {
  const observed =
    expected === null ? `${inspected} inspected` : `${inspected} of ${expected} inspected`;
  return issue ? `${observed}. ${ciIssue(issue)}` : observed;
}

export function ciFailure(check: GitHubCiCheck): boolean {
  return (
    check.state === "failed" || check.state === "cancelled" || check.state === "action_required"
  );
}

export function ciPending(check: GitHubCiCheck): boolean {
  return check.state === "pending" || check.state === "queued" || check.state === "waiting";
}

export function ciSummary(snapshot: GitHubCiSnapshot | null, stale: boolean): string {
  if (stale) return "Refresh failed. Current checks unknown.";
  if (!snapshot) return "Checks unavailable";
  const { checks, complete, headIssue } = snapshot;
  const failed = checks.filter(ciFailure).length;
  const pending = checks.filter(ciPending).length;
  if (!complete) {
    const observed = failed && !headIssue ? ` · ${failed} failing so far` : "";
    return `Incomplete · ${checks.length} inspected${observed}`;
  }
  if (!checks.length) return "No reported checks";
  const count = failed
    ? `${failed} failing of ${checks.length}`
    : `${checks.length} check${checks.length === 1 ? "" : "s"}`;
  return pending ? `${count} · ${pending} pending` : count;
}

export function selectedCi(
  snapshot: GitHubCiSnapshot | null | undefined,
  repository: string | null,
  number: number,
) {
  return snapshot?.repository === repository && snapshot?.number === number ? snapshot : null;
}

export function ciJobUrl(snapshot: GitHubCiSnapshot, check: GitHubCiCheck): string {
  const repo = `https://github.com/${snapshot.repository}`;
  return check.runId && check.jobId
    ? `${repo}/actions/runs/${check.runId}/job/${check.jobId}`
    : check.kind === "run"
      ? `${repo}/runs/${check.id}`
      : `${repo}/commit/${snapshot.headSha}/checks`;
}
