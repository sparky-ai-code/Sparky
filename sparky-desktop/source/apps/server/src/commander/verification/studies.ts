import { readTestRun, type TestRun } from "./testReport.ts";

export interface Candidate {
  readonly attemptId: string;
  readonly model: string;
  readonly task: string;
  readonly snapshot: string;
  readonly tools: string;
  readonly fixture: string;
  readonly rubric: string;
  /** An already permission-filtered diff, not a path to read. */
  readonly diff: string;
  readonly check: TestRun;
}

export type Vote = "A" | "B" | "tie" | "neither";
const named = (value: unknown): value is string => typeof value === "string" && !!value.trim();

/** Keep the answer key in the closure, not the display data. Voting never edits a checkout. */
export function blindComparison(first: Candidate, second: Candidate, reverse: boolean) {
  const mismatches = (["task", "snapshot", "tools", "fixture", "rubric"] as const).filter(
    (field) => !named(first[field]) || first[field] !== second[field],
  );
  if (mismatches.length) return { kind: "mismatch" as const, mismatches };
  if (
    !named(first.attemptId) ||
    !named(second.attemptId) ||
    first.attemptId === second.attemptId ||
    !named(first.model) ||
    !named(second.model)
  )
    throw new Error("Two identified attempts required.");
  if (first.check.scope !== second.check.scope || first.check.selector !== second.check.selector) {
    return { kind: "mismatch" as const, mismatches: ["scope"] };
  }
  const [a, b] = reverse ? [second, first] : [first, second];
  const mask = (candidate: Candidate) => {
    const test = readTestRun(candidate.check);
    let diff = candidate.diff;
    for (const label of [a.model, b.model, a.attemptId, b.attemptId].sort(
      (x, y) => y.length - x.length,
    )) {
      diff = diff.replaceAll(label, "[masked]");
    }
    return { diff, check: test.state, counts: test.counts };
  };
  const reveal = (candidate: Candidate) => ({
    attemptId: candidate.attemptId,
    model: candidate.model,
  });
  return {
    kind: "ballot" as const,
    choices: { A: mask(a), B: mask(b) },
    vote(choice: Vote) {
      if (!["A", "B", "tie", "neither"].includes(choice)) throw new Error("Invalid vote.");
      return {
        choice,
        selected: choice === "A" ? a.attemptId : choice === "B" ? b.attemptId : null,
        A: reveal(a),
        B: reveal(b),
      };
    },
  };
}

export interface Trial {
  readonly id: string;
  readonly studyId: string;
  readonly protocol: string;
  readonly caseId: string;
  readonly kind: "fresh" | "retry";
  readonly attempt: number;
  readonly outcome: "passed" | "failed" | "unscored";
  readonly costMicros: number;
}

export interface Study {
  readonly id: string;
  /** Frozen task, starting inputs, environment and rubric fingerprint. */
  readonly protocol: string;
  readonly cases: readonly string[];
  readonly repetitions: number;
  readonly maxRuns: number;
  readonly maxCostMicros: number;
}

function natural(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

/** Account for every run and cost, but don't score corrective retries as fresh trials. */
export function summarizeStudy(plan: Study, trials: readonly Trial[]) {
  if (
    !named(plan.id) ||
    !named(plan.protocol) ||
    !Array.isArray(plan.cases) ||
    !plan.cases.length ||
    !plan.cases.every(named) ||
    new Set(plan.cases).size !== plan.cases.length ||
    !natural(plan.repetitions) ||
    !plan.repetitions ||
    !natural(plan.maxRuns) ||
    !natural(plan.maxCostMicros) ||
    plan.cases.length * plan.repetitions > plan.maxRuns
  ) {
    throw new Error("Invalid study or run limit.");
  }
  const cases = new Map(plan.cases.map((id) => [id, new Map<number, Trial>()]));
  const seen = new Set<string>();
  const retries: string[] = [];
  let costMicros = 0;
  for (const trial of trials) {
    if (trial.studyId !== plan.id) continue;
    const group = cases.get(trial.caseId);
    if (
      !group ||
      trial.protocol !== plan.protocol ||
      !named(trial.id) ||
      seen.has(trial.id) ||
      !natural(trial.attempt) ||
      trial.attempt < 1 ||
      trial.attempt > plan.repetitions ||
      !natural(trial.costMicros) ||
      !["passed", "failed", "unscored"].includes(trial.outcome)
    ) {
      throw new Error("Trial identity, cost or input mismatch.");
    }
    seen.add(trial.id);
    costMicros += trial.costMicros;
    if (seen.size > plan.maxRuns || costMicros > plan.maxCostMicros)
      throw new Error("Study exceeded its limit.");
    if (trial.kind === "retry") retries.push(trial.id);
    else {
      if (trial.kind !== "fresh" || group.has(trial.attempt)) throw new Error("Ambiguous attempt.");
      group.set(trial.attempt, trial);
    }
  }
  return {
    studyId: plan.id,
    costMicros,
    retries,
    totalRuns: seen.size,
    cases: Array.from(cases, ([caseId, group]) => {
      const rows = Array.from(group.values()).sort((a, b) => a.attempt - b.attempt);
      const count = (outcome: Trial["outcome"]) => rows.filter((t) => t.outcome === outcome).length;
      return {
        caseId,
        first: group.get(1)?.outcome ?? null,
        passed: count("passed"),
        failed: count("failed"),
        unscored: count("unscored"),
        missing: plan.repetitions - group.size,
        trialIds: rows.map((t) => t.id),
      };
    }),
  };
}
