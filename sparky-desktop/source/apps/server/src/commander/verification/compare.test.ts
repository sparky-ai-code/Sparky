import { describe, expect, it } from "vite-plus/test";
import { compareChecks, type CheckSample } from "./compare.ts";

const expectedFailure = "invoice: got 10.24 instead of 10.25";
const candidate: CheckSample = {
  check: "assert-total=10.25",
  fixture: "invoice-v1",
  configuration: "usd",
  environment: "node24",
  eventId: "second",
  snapshot: "patch",
  outcome: "passed",
};
const baseline: CheckSample = {
  ...candidate,
  eventId: "first",
  snapshot: "base",
  outcome: "failed",
  failureSignature: expectedFailure,
};
const pair = {
  baseSnapshot: "base",
  candidateSnapshot: "patch",
  baseline,
  candidate,
  expectedFailure,
};

describe("frozen comparisons", () => {
  it("proves a fix only after a matched failure on the unmodified reproduction", () => {
    expect(compareChecks(pair)).toMatchObject({
      attribution: "resolved",
      reproduction: "reproduced-and-fixed",
    });
    expect(compareChecks({ ...pair, expectedFailure: "different reason" }).reproduction).toBe(
      "unexpected-failure",
    );
    expect(
      compareChecks({ ...pair, baseline: { ...baseline, outcome: "blocked" } }).reproduction,
    ).toBe("blocked");
    expect(
      compareChecks({ ...pair, candidate: { ...candidate, check: "assert-total=10.24" } })
        .reproduction,
    ).toBe("changed-check");
    expect(
      compareChecks({ ...pair, baseline: { ...candidate, eventId: "first", snapshot: "base" } })
        .reproduction,
    ).toBe("not-reproduced");
  });

  it("distinguishes new failures from earlier and materially different failures", () => {
    const failing = { ...candidate, outcome: "failed" as const, failureSignature: expectedFailure };
    const oldPass = { ...candidate, eventId: "first", snapshot: "base" };
    for (let index = 0; index < 20; index++) {
      const id = "patch-" + index;
      const test = {
        ...pair,
        candidateSnapshot: id,
        candidate: { ...failing, snapshot: id, eventId: id },
      };
      expect(compareChecks(test).attribution).toBe("also-failed-before");
      expect(compareChecks({ ...test, baseline: oldPass }).attribution).toBe("new-failure");
      expect(
        compareChecks({ ...test, baseline: { ...baseline, failureSignature: "rounding down" } })
          .attribution,
      ).toBe("changed-failure");
      expect(compareChecks({ ...test, baseline: null }).attribution).toBe("no-comparable-baseline");
    }
  });

  it("refuses to reuse baselines from another environment, revision or fixture", () => {
    for (const change of [
      { environment: "node22" },
      { snapshot: "old" },
      { fixture: "v2" },
      { configuration: "eur" },
      { eventId: "second" },
    ]) {
      expect(compareChecks({ ...pair, baseline: { ...baseline, ...change } }).attribution).toBe(
        "no-comparable-baseline",
      );
    }
  });
});
