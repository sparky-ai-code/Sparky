/** A single frozen check, not a grouped suite result or a free-form error message. */
export interface CheckSample {
  readonly snapshot: string;
  readonly check: string;
  readonly fixture: string;
  readonly configuration: string;
  readonly environment: string;
  readonly eventId: string;
  readonly outcome: "passed" | "failed" | "blocked" | "unstable";
  readonly failureSignature?: string;
}

export interface Comparison {
  readonly baseSnapshot: string;
  readonly candidateSnapshot: string;
  readonly baseline: CheckSample | null;
  readonly candidate: CheckSample;
  /** Failure signature the original reproduction was expected to exhibit. */
  readonly expectedFailure?: string;
}

const isId = (value: unknown) => typeof value === "string" && value.trim().length > 0;

export function compareChecks(pair: Comparison) {
  const {
    baseline: before,
    candidate: after,
    baseSnapshot,
    candidateSnapshot,
    expectedFailure,
  } = pair;
  const refs = {
    reproductionRequested: expectedFailure !== undefined,
    baselineEvent: before?.eventId ?? null,
    candidateEvent: after.eventId,
  };
  function incomparable(reason: string) {
    return { ...refs, attribution: "no-comparable-baseline", reproduction: reason };
  }
  if (!before) return incomparable("missing-baseline");
  if (
    !isId(baseSnapshot) ||
    !isId(candidateSnapshot) ||
    baseSnapshot === candidateSnapshot ||
    before.snapshot !== baseSnapshot ||
    after.snapshot !== candidateSnapshot ||
    !isId(before.eventId) ||
    !isId(after.eventId) ||
    before.eventId === after.eventId
  ) {
    return incomparable("snapshot-mismatch");
  }
  for (const key of ["check", "fixture", "configuration", "environment"] as const) {
    if (!isId(before[key]) || before[key] !== after[key]) return incomparable("changed-" + key);
  }
  for (const sample of [before, after]) {
    if (sample.outcome === "blocked" || sample.outcome === "unstable")
      return incomparable(sample.outcome);
    if (sample.outcome !== "passed" && sample.outcome !== "failed") return incomparable("unknown");
    if (sample.outcome === "failed" && !isId(sample.failureSignature))
      return incomparable("missing-failure-signature");
    if (sample.outcome === "passed" && sample.failureSignature !== undefined)
      return incomparable("inconsistent-result");
  }
  if (before.outcome === "passed") {
    return {
      ...refs,
      attribution: after.outcome === "passed" ? "unchanged-pass" : "new-failure",
      reproduction: "not-reproduced",
    };
  }
  if (after.outcome === "failed") {
    return {
      ...refs,
      attribution:
        before.failureSignature === after.failureSignature
          ? "also-failed-before"
          : "changed-failure",
      reproduction: "not-fixed",
    };
  }
  return {
    ...refs,
    attribution: "resolved",
    reproduction:
      isId(expectedFailure) && before.failureSignature === expectedFailure
        ? "reproduced-and-fixed"
        : "unexpected-failure",
  };
}
