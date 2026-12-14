import { describe, expect, it } from "vite-plus/test";
import { reviewCheckChange } from "./checkChanges.ts";

const original = {
  changeId: "diff-1",
  path: "invoice.test.ts",
  before: 'it("rounds", () => {\n  expect(total).toBe(12.25);\n});',
};

describe("changed checks", () => {
  it("locates removed assertions and revised expectations on the correct side", () => {
    expect(reviewCheckChange({ ...original, after: "" }).warnings).toEqual([
      { path: original.path, kind: "assertion-removed", side: "before", line: 2 },
    ]);
    const after = original.before.replace("toBe(12.25)", "toBeGreaterThan(0)");
    expect(reviewCheckChange({ ...original, after }).warnings).toMatchObject([
      { kind: "expectation-changed", side: "after", line: 2, previousLine: 2 },
    ]);
  });

  it("surfaces new skips, selection narrowing and changed snapshots", () => {
    const change = (marker: string) =>
      reviewCheckChange({
        ...original,
        after: original.before.replace("it(", "it." + marker + "("),
      });
    expect(change("skip").warnings[0]?.kind).toBe("skipped");
    expect(change("only").warnings[0]?.kind).toBe("narrowed");
    expect(
      reviewCheckChange({
        ...original,
        path: "invoice.snap",
        before: "header\nold",
        after: "header\nnew",
      }).warnings[0],
    ).toMatchObject({ kind: "snapshot-changed", line: 2 });
  });

  it("leaves additional coverage and local variable renames out of the warning queue", () => {
    const after =
      original.before.replace("total", "amount") + '\nit("other", () => {\nexpect(a).toBe(2);\n});';
    expect(reviewCheckChange({ ...original, after })).toMatchObject({
      warnings: [],
      needsReview: false,
    });
  });

  it("keeps warnings after signoff and invalidates acceptance for the next diff", () => {
    const acceptance = {
      changeId: original.changeId,
      path: original.path,
      reviewer: "Lee",
      reason: "Spec updated",
    };
    const change = { ...original, after: "", acceptance };
    const result = reviewCheckChange(change);
    expect(result.warnings).toHaveLength(1);
    expect(result.accepted).toEqual(acceptance);
    expect(result.needsReview).toBe(false);
    expect(reviewCheckChange({ ...change, changeId: "diff-2" }).needsReview).toBe(true);
    expect(
      reviewCheckChange({ ...change, acceptance: { ...acceptance, reason: " " } }).needsReview,
    ).toBe(true);
  });
});
