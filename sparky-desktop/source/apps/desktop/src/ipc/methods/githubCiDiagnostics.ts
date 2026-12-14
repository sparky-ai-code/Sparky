import type { GitHubCiDiagnostics, GitHubCiIssue, GitHubCiSnapshot } from "@sparky/contracts";
import {
  ciHttpIssue,
  failedCheck,
  isId,
  isRecord,
  matchesPull,
  readCiPage,
  safeCheckName,
  type ReadGitHubCi,
} from "./githubCi.ts";

type Required = { name: string; appId: number | null };
type Policy = { issue: GitHubCiIssue | null; required: Required[] };

function parseRequired(items: unknown): Policy {
  const required: Required[] = [];
  if (!Array.isArray(items)) return { required, issue: "invalid" };
  for (const entry of items) {
    const name = safeCheckName(
      typeof entry === "string" ? entry : isRecord(entry) ? entry.context : null,
    );
    const id = isRecord(entry) ? (entry.app_id ?? entry.integration_id) : null;
    if (!name || (id != null && id !== -1 && !isId(id))) return { required, issue: "invalid" };
    required.push({ name, appId: isId(id) ? id : null });
  }
  return { required, issue: null };
}

async function readRules(read: ReadGitHubCi, path: string): Promise<Policy> {
  const required: Required[] = [];
  for (let page = 1; page <= 5; page++) {
    const result = await readCiPage(read, `${path}?per_page=100&page=${page}`);
    if ("issue" in result) return { required, issue: result.issue };
    if (!Array.isArray(result.value)) return { required, issue: "invalid" };
    for (const rule of result.value) {
      if (!isRecord(rule) || typeof rule.type !== "string") return { required, issue: "invalid" };
      if (rule.type !== "required_status_checks") continue;
      if (!isRecord(rule.parameters)) return { required, issue: "invalid" };
      const part = parseRequired(rule.parameters.required_status_checks);
      if (part.issue) return { required, issue: part.issue };
      required.push(...part.required);
    }
    if (!result.hasNext && result.value.length < 100) return { required, issue: null };
  }
  return { required, issue: "limit" };
}

async function readClassic(read: ReadGitHubCi, path: string): Promise<Policy> {
  const result = await readCiPage(read, path);
  if ("issue" in result) return { required: [], issue: result.issue };
  if (!isRecord(result.value)) return { required: [], issue: "invalid" };
  return parseRequired(result.value.checks ?? result.value.contexts);
}

async function probeLogAccess(
  read: ReadGitHubCi,
  base: string,
  id: number | null,
): Promise<GitHubCiIssue | null> {
  if (id === null) return null;
  try {
    // GitHub grants a 302 to a short-lived signed URL. Do not follow, store,
    // print or even read that URL. Never fetch the log body or grant new scopes.
    const response = await read(`${base}/actions/jobs/${id}/logs`, { redirect: "manual" });
    await response.body?.cancel().catch(() => undefined);
    return response.status === 302 ? null : ciHttpIssue(response);
  } catch {
    return "unavailable";
  }
}

function stateFor(
  ci: GitHubCiSnapshot,
  required: Required,
): GitHubCiDiagnostics["contexts"][number]["state"] {
  if (required.name.includes("[redacted]")) return "unknown";
  const named = ci.checks.filter((c) => c.name === required.name);
  const found = named.filter((c) => required.appId === null || c.appId === required.appId);
  if (!found.length) {
    if (!ci.complete || named.some((c) => c.appId === null)) return "unknown";
    return named.length ? "other-app" : "missing";
  }
  if (found.some((c) => c.state === "action_required")) return "action";
  if (found.some(failedCheck)) return "failed";
  if (found.some((c) => c.state === "waiting")) return "waiting";
  if (found.some((c) => c.state === "queued")) return "queued";
  if (found.some((c) => c.state === "pending")) return "pending";
  return ci.complete ? "reported" : "unknown";
}

export async function inspectCi(
  read: ReadGitHubCi,
  ci: GitHubCiSnapshot,
  branch: string,
): Promise<GitHubCiDiagnostics | null> {
  if (ci.headIssue || !branch || branch === "." || branch === ".." || branch.length > 255)
    return null;
  const base = `/repos/${ci.repository}`;
  const escaped = encodeURIComponent(branch);
  const finished = ci.checks.filter(
    (c) => c.jobId !== null && !["pending", "queued", "waiting"].includes(c.state),
  );
  const logJobId = (finished.find(failedCheck) ?? finished[0])?.jobId ?? null;
  const [rules, classic, logIssue] = await Promise.all([
    readRules(read, `${base}/rules/branches/${escaped}`),
    readClassic(read, `${base}/branches/${escaped}/protection/required_status_checks`),
    probeLogAccess(read, base, logJobId),
  ]);
  const latest = await readCiPage(read, `${base}/pulls/${ci.number}`);
  if (
    "issue" in latest ||
    !matchesPull(latest.value, ci) ||
    !isRecord(latest.value) ||
    !isRecord(latest.value.base) ||
    latest.value.base.ref !== branch
  )
    return null;
  const unique = new Map(
    [...rules.required, ...classic.required].map((c) => [`${c.appId}:${c.name}`, c]),
  );
  return {
    branch,
    rulesIssue: rules.issue,
    classicIssue: classic.issue,
    logJobId,
    logIssue,
    contexts: [...unique.values()].map((c) => ({ ...c, state: stateFor(ci, c) })),
  };
}
