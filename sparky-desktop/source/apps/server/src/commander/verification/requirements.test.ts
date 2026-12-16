import { describe, expect, it } from "vite-plus/test";
import { assessRequirement, type Requirement, type Snapshot } from "./requirements.ts";
import { runWith } from "./fixtures.ts";

const base: Snapshot = {
  revision: "main-a",
  configuration: "profile-1",
  inputs: { invoicing: "digest-a@1", search: "digest-b@1" },
};
const requirement: Requirement = {
  id: "rounding",
  workerId: "finance",
  eventId: "event-2",
  claimedPassed: true,
  dependencies: ["invoicing"],
  check: { scope: "suite", selector: "packages/accounting" },
};
const link = { requirementId: "rounding", workerId: "finance", eventId: "event-2" };
const test = { ...link, kind: "vitest" as const, start: base, end: base, run: runWith("passed") };

describe("requirement evidence", () => {
  it("separates five verified jobs from fifteen identical unsupported completion claims", () => {
    const rows = Array.from({ length: 20 }, (_, i) => {
      const workerId = "worker-" + i;
      const req = { ...requirement, workerId };
      const row = { requirement: req, current: base };
      if (i < 5) return assessRequirement({ ...row, observation: { ...test, workerId } });
      if (i < 10) return assessRequirement(row);
      if (i < 15)
        return assessRequirement({
          ...row,
          observation: { ...test, workerId, run: runWith("failed") },
        });
      return assessRequirement({ ...row, observation: { ...link, workerId, kind: "blocked" } });
    });
    for (const status of ["passed", "failed", "not-checked", "blocked"]) {
      expect(rows.filter((r) => r.status === status)).toHaveLength(5);
    }
    expect(rows.filter((r) => r.unsupportedClaim)).toHaveLength(15);
    expect(rows[0]?.eventId).toBe("event-2");
  });

  it("rejects cross-worker, cross-requirement and wrong event evidence", () => {
    const args = { requirement, current: base };
    for (const mismatch of [
      { workerId: "other" },
      { requirementId: "tax" },
      { eventId: "event-3" },
    ]) {
      expect(assessRequirement({ ...args, observation: { ...test, ...mismatch } })).toMatchObject({
        status: "not-checked",
        eventId: null,
      });
    }
    expect(assessRequirement({ ...args, observation: { ...link, kind: "running" } }).status).toBe(
      "running",
    );
    expect(
      assessRequirement({
        ...args,
        observation: { ...test, run: { ...test.run, scope: "selection" } },
      }).reason,
    ).toBe("scope-mismatch");
  });

  it("credits only the agreed named human review", () => {
    const observation = {
      ...link,
      kind: "human" as const,
      reviewer: "Alex",
      passed: true,
      start: base,
      end: base,
    };
    expect(assessRequirement({ requirement, current: base, observation }).status).toBe(
      "not-checked",
    );
    const args = { requirement: { ...requirement, check: "human" as const }, current: base };
    expect(assessRequirement({ ...args, observation }).status).toBe("passed");
    expect(
      assessRequirement({ ...args, observation: { ...observation, reviewer: " " } }).status,
    ).toBe("not-checked");
  });

  it("expires only dependent checks on edit and all checks on configuration change", () => {
    const current = { ...base, inputs: { ...base.inputs, invoicing: "digest-a@2" } };
    const check = (dependencies: string[], snapshot: Snapshot) =>
      assessRequirement({
        requirement: { ...requirement, dependencies },
        observation: test,
        current: snapshot,
      });
    expect(check(["invoicing"], current).status).toBe("stale");
    expect(check(["search"], current).status).toBe("passed");
    for (const dependency of ["invoicing", "search"]) {
      expect(check([dependency], { ...base, configuration: "profile-2" }).status).toBe("stale");
      expect(check([dependency], { ...base, revision: "patched" }).status).toBe("stale");
    }
  });

  it("ignores passes spanning a concurrent edit or missing input scope", () => {
    const current = { ...base, revision: "patched" };
    expect(
      assessRequirement({ requirement, observation: { ...test, end: current }, current }).reason,
    ).toBe("changed-during-run");
    for (const dependencies of [[], ["untracked"], ["toString"]]) {
      expect(
        assessRequirement({
          requirement: { ...requirement, dependencies },
          observation: test,
          current: base,
        }).reason,
      ).toBe("freshness-unknown");
    }
  });
});
