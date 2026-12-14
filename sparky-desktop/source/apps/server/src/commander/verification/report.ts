import { reviewCheckChange, type CheckChange } from "./checkChanges.ts";
import { compareChecks, type Comparison } from "./compare.ts";
import { assessRequirement, type RequirementEvidence } from "./requirements.ts";
import { summarizeStudy, type Study, type Trial } from "./studies.ts";

interface Criterion {
  readonly workerId: string;
  readonly id: string;
}

interface Rubric {
  readonly version: string;
  readonly required: readonly Criterion[];
}

export interface ReportInput {
  readonly version: 1;
  readonly evidence?: readonly RequirementEvidence[];
  readonly changes?: readonly CheckChange[];
  readonly comparisons?: readonly Comparison[];
  readonly studies?: readonly { readonly plan: Study; readonly trials: readonly Trial[] }[];
  readonly rubrics?: readonly Rubric[];
}

function criterionKey({ workerId, id }: Criterion): string {
  if (typeof workerId !== "string" || !workerId.trim() || typeof id !== "string" || !id.trim()) {
    throw new Error("Missing criterion identity.");
  }
  return JSON.stringify([workerId, id]);
}

/** Deterministic read-only rescore. Do not invoke a model, a runner, or any input-supplied code. */
export function evidenceReport(input: ReportInput) {
  const {
    version,
    evidence = [],
    changes = [],
    comparisons = [],
    studies = [],
    rubrics = [],
  } = input;
  if (
    version !== 1 ||
    ![evidence, changes, comparisons, studies, rubrics].every(Array.isArray) ||
    !(evidence.length || changes.length || comparisons.length || studies.length)
  ) {
    throw new Error("Expected a nonempty v1 report.");
  }
  const results = evidence.map((row) => {
    if (typeof row.requirement.claimedPassed !== "boolean")
      throw new Error("Missing claim status.");
    return assessRequirement(row);
  });
  const byRequirement = new Map(results.map((row) => [criterionKey(row), row]));
  if (byRequirement.size !== results.length) throw new Error("Duplicate worker requirement.");
  const versions = new Set<string>();
  const scores = rubrics.map((rubric) => {
    if (
      typeof rubric.version !== "string" ||
      !rubric.version.trim() ||
      versions.has(rubric.version) ||
      !Array.isArray(rubric.required) ||
      !rubric.required.length
    )
      throw new Error("Invalid rubric.");
    versions.add(rubric.version);
    const keys = rubric.required.map(criterionKey);
    if (new Set(keys).size !== keys.length) throw new Error("Duplicate criterion.");
    const criteria = keys.map((key) => {
      const result = byRequirement.get(key);
      if (!result) throw new Error("Missing criterion.");
      const { id, workerId, eventId, status, reason } = result;
      return { id, workerId, eventId, status, reason };
    });
    return {
      version: rubric.version,
      satisfied: criteria.every((c) => c.status === "passed"),
      criteria,
    };
  });
  return {
    version,
    results,
    scores,
    changes: changes.map(reviewCheckChange),
    comparisons: comparisons.map(compareChecks),
    studies: studies.map(({ plan, trials }) => summarizeStudy(plan, trials)),
  };
}
