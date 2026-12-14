import * as Schema from "effect/Schema";

// Structured metadata only: no output, annotations, log URLs, tokens or provider error bodies.
export const GitHubCiIssue = Schema.Literals([
  "auth",
  "forbidden",
  "not-found",
  "limited",
  "unavailable",
  "invalid",
  "incomplete",
  "changed",
  "limit",
]);
export type GitHubCiIssue = typeof GitHubCiIssue.Type;

const SourceCoverage = Schema.Struct({
  inspected: Schema.Number,
  expected: Schema.NullOr(Schema.Number),
  issue: Schema.NullOr(GitHubCiIssue),
});

const Check = Schema.Struct({
  kind: Schema.Literals(["run", "status"]),
  id: Schema.Number,
  name: Schema.String,
  appId: Schema.NullOr(Schema.Number),
  runId: Schema.NullOr(Schema.Number),
  jobId: Schema.NullOr(Schema.Number),
  state: Schema.Literals([
    "failed",
    "cancelled",
    "action_required",
    "pending",
    "queued",
    "waiting",
    "passed",
    "skipped",
    "neutral",
  ]),
});
export type GitHubCiCheck = typeof Check.Type;

export const GitHubCiDiagnostics = Schema.Struct({
  branch: Schema.String,
  rulesIssue: Schema.NullOr(GitHubCiIssue),
  classicIssue: Schema.NullOr(GitHubCiIssue),
  logJobId: Schema.NullOr(Schema.Number),
  logIssue: Schema.NullOr(GitHubCiIssue),
  contexts: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      appId: Schema.NullOr(Schema.Number),
      state: Schema.Literals([
        "missing",
        "other-app",
        "unknown",
        "failed",
        "action",
        "waiting",
        "queued",
        "pending",
        "reported",
      ]),
    }),
  ),
});
export type GitHubCiDiagnostics = typeof GitHubCiDiagnostics.Type;

export const GitHubCiSnapshot = Schema.Struct({
  diagnostics: Schema.optional(GitHubCiDiagnostics),
  repository: Schema.String,
  number: Schema.Number,
  headSha: Schema.String,
  checkedAt: Schema.Number,
  headIssue: Schema.NullOr(GitHubCiIssue),
  suiteIssue: Schema.NullOr(GitHubCiIssue),
  runs: SourceCoverage,
  statuses: SourceCoverage,
  checks: Schema.Array(Check),
  complete: Schema.Boolean,
});
export type GitHubCiSnapshot = typeof GitHubCiSnapshot.Type;
