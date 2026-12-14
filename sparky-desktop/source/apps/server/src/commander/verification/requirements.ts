import { readTestRun, type TestResult, type TestRun } from "./testReport.ts";

/** Fingerprints must cover uncommitted files and an edit generation, including reverted edits. */
export interface Snapshot {
  readonly revision: string;
  readonly configuration: string;
  readonly inputs: Readonly<Record<string, string>>;
}

export interface Requirement {
  readonly id: string;
  readonly workerId: string;
  /** An explicit, immutable reference. Do not assume the most recent message is evidence. */
  readonly eventId: string | null;
  readonly dependencies: readonly string[];
  readonly check: Pick<TestRun, "scope" | "selector"> | "human";
  readonly claimedPassed: boolean;
}

export type Observation = {
  readonly workerId: string;
  readonly requirementId: string;
  readonly eventId: string;
} & (
  | { readonly kind: "running" | "blocked" }
  | ({
      readonly start: Snapshot;
      readonly end: Snapshot;
    } & (
      | { readonly kind: "vitest"; readonly run: TestRun }
      | { readonly kind: "human"; readonly reviewer: string; readonly passed: boolean }
    ))
);

export interface RequirementEvidence {
  readonly requirement: Requirement;
  /** Host-owned observations only. Never derive an observation from a worker's reply. */
  readonly observation?: Observation;
  readonly current: Snapshot | null;
}

export interface RequirementResult {
  readonly id: string;
  readonly workerId: string;
  readonly eventId: string | null;
  readonly status: "passed" | "failed" | "blocked" | "running" | "not-checked" | "stale";
  readonly reason: string;
  readonly unsupportedClaim: boolean;
  readonly test?: TestResult;
}

function present(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function freshness(
  dependencies: readonly string[],
  start: Snapshot,
  end: Snapshot,
  current: Snapshot | null,
): "current" | "unknown" | "changed-during-run" | "changed-since-run" {
  if (!current || !Array.isArray(dependencies) || dependencies.length === 0) return "unknown";
  for (const snapshot of [start, end, current]) {
    if (
      !snapshot ||
      !present(snapshot.revision) ||
      !present(snapshot.configuration) ||
      !snapshot.inputs ||
      typeof snapshot.inputs !== "object" ||
      Array.isArray(snapshot.inputs) ||
      !dependencies.every(
        (key) =>
          present(key) && Object.hasOwn(snapshot.inputs, key) && present(snapshot.inputs[key]),
      )
    )
      return "unknown";
  }
  const differs = (a: Snapshot, b: Snapshot) =>
    a.revision !== b.revision ||
    a.configuration !== b.configuration ||
    dependencies.some((key) => a.inputs[key] !== b.inputs[key]);
  if (differs(start, end)) return "changed-during-run";
  if (differs(end, current)) return "changed-since-run";
  return "current";
}

/** Completion, judge agreement, observed evidence and freshness are four different things. */
export function assessRequirement({
  requirement: req,
  observation: obs,
  current,
}: RequirementEvidence): RequirementResult {
  const bound =
    obs !== undefined &&
    present(req.id) &&
    present(req.workerId) &&
    present(req.eventId) &&
    req.eventId === obs.eventId &&
    req.workerId === obs.workerId &&
    req.id === obs.requirementId;
  const result = (
    status: RequirementResult["status"],
    reason: string,
    test?: TestResult,
  ): RequirementResult => ({
    id: req.id,
    workerId: req.workerId,
    eventId: bound ? req.eventId : null,
    status,
    reason,
    unsupportedClaim: req.claimedPassed && status !== "passed",
    ...(test ? { test } : {}),
  });
  if (!bound) return result("not-checked", "no-matching-observation");
  if (obs.kind === "running" || obs.kind === "blocked") return result(obs.kind, obs.kind);
  let test: TestResult | undefined;
  if (obs.kind === "vitest") {
    test = readTestRun(obs.run);
    if (
      req.check === "human" ||
      req.check.scope !== test.scope ||
      req.check.selector !== test.selector
    ) {
      return result("not-checked", "scope-mismatch", test);
    }
    if (test.state === "failed") return result("failed", "runner-failed", test);
    if (test.state !== "passed" && test.state !== "targeted")
      return result("not-checked", test.state, test);
  } else if (obs.kind === "human") {
    if (req.check !== "human" || !present(obs.reviewer) || typeof obs.passed !== "boolean") {
      return result("not-checked", "missing-human-review");
    }
    if (!obs.passed) return result("failed", "human-rejected");
  } else return result("not-checked", "unknown-source");
  const when = freshness(req.dependencies, obs.start, obs.end, current);
  if (when === "unknown") return result("not-checked", "freshness-unknown", test);
  if (when !== "current") return result("stale", when, test);
  return result("passed", test?.state ?? "human-confirmed", test);
}
