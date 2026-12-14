import { describe, expect, it } from "vite-plus/test";
import { runWith } from "./fixtures.ts";
import { blindComparison, summarizeStudy, type Study, type Trial } from "./studies.ts";

const candidate = {
  task: "billing",
  snapshot: "base",
  tools: "desktop",
  fixture: "invoice-1",
  rubric: "accuracy",
  attemptId: "candidate-one",
  model: "Example model",
  diff: "round up // Example model",
  check: runWith("passed"),
};
const other = {
  ...candidate,
  attemptId: "candidate-two",
  model: "Other model",
  diff: "round down",
  check: runWith("failed"),
};
const plan: Study = {
  id: "study-A",
  protocol: "bench-1",
  cases: ["invoice", "total", "date"],
  repetitions: 5,
  maxRuns: 16,
  maxCostMicros: 16,
};
const trials: Trial[] = plan.cases.flatMap((caseId) =>
  Array.from(
    { length: 5 },
    (_, i): Trial => ({
      id: caseId + "-" + i,
      caseId,
      protocol: plan.protocol,
      studyId: plan.id,
      kind: "fresh",
      attempt: i + 1,
      costMicros: 1,
      outcome:
        caseId === "invoice" || !i || (caseId === "total" && i === 1)
          ? "passed"
          : caseId === "date"
            ? "unscored"
            : "failed",
    }),
  ),
);

describe("offline studies", () => {
  it("masks candidate identity and preserves the chosen patch when presentation reverses", () => {
    for (const reverse of [false, true]) {
      const ballot = blindComparison(candidate, other, reverse);
      if (ballot.kind !== "ballot") throw new Error("Matched attempts expected");
      expect(JSON.stringify(ballot.choices)).not.toContain("model");
      expect(ballot.choices[reverse ? "B" : "A"].check).toBe("passed");
      expect(ballot.vote(reverse ? "B" : "A").selected).toBe(candidate.attemptId);
      expect(ballot.vote("tie").selected).toBeNull();
      expect(ballot.vote("neither").selected).toBeNull();
    }
  });

  it("refuses a comparison from a different starting snapshot or test scope", () => {
    expect(blindComparison(candidate, { ...other, snapshot: "other" }, false)).toMatchObject({
      mismatches: ["snapshot"],
    });
    expect(
      blindComparison(candidate, { ...other, check: { ...other.check, selector: "other" } }, false),
    ).toMatchObject({ mismatches: ["scope"] });
  });

  it("preserves all fifteen trial IDs and distinguishes unscored runs from failures", () => {
    const result = summarizeStudy(plan, [...trials].reverse());
    expect(result.cases).toMatchObject([
      { passed: 5, failed: 0, unscored: 0 },
      { passed: 2, failed: 3, unscored: 0 },
      { passed: 1, failed: 0, unscored: 4 },
    ]);
    expect(result.cases.flatMap((c) => c.trialIds)).toEqual(trials.map((t) => t.id));
    expect(result.cases.every((c) => c.first === "passed")).toBe(true);
    expect(summarizeStudy({ ...plan, id: "study-B" }, trials).totalRuns).toBe(0);
  });

  it("counts retries toward the cap but never toward independent successes", () => {
    const first = trials[0];
    if (!first) throw new Error("Missing fixture");
    const repeated = [...trials, { ...first, id: "retry", kind: "retry" as const }];
    const result = summarizeStudy(plan, repeated);
    expect(result).toMatchObject({ costMicros: 16, totalRuns: 16, retries: ["retry"] });
    expect(result.cases[0]?.passed).toBe(5);
    expect(() => summarizeStudy({ ...plan, maxRuns: 15 }, repeated)).toThrow();
    expect(() => summarizeStudy({ ...plan, maxCostMicros: 15 }, repeated)).toThrow();
    expect(() => summarizeStudy(plan, [...trials, first])).toThrow();
  });
});
