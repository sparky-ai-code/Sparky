import { describe, expect, it } from "vite-plus/test";
import { evidenceReport, type ReportInput } from "./report.ts";

const item = { workerId: "finance", id: "invoice" };
const second = { workerId: "finance", id: "tax" };
const current = { revision: "patch", configuration: "USD", inputs: { billing: "rev-3" } };
const evidence = {
  requirement: {
    ...item,
    claimedPassed: true,
    eventId: "event-1",
    check: "human" as const,
    dependencies: ["billing"],
  },
  observation: {
    workerId: item.workerId,
    requirementId: item.id,
    eventId: "event-1",
    kind: "human" as const,
    reviewer: "Lee",
    passed: true,
    start: current,
    end: current,
  },
  current,
};
const report: ReportInput = {
  version: 1,
  evidence: [
    evidence,
    { requirement: { ...evidence.requirement, ...second, eventId: null }, current },
  ],
  rubrics: [
    { version: "original", required: [item] },
    { version: "updated", required: [item, second] },
  ],
};

describe("offline evidence report", () => {
  it("retains both rubric scores and event references without rerunning anything", () => {
    const result = evidenceReport(report);
    expect(result.scores).toMatchObject([
      {
        version: "original",
        satisfied: true,
        criteria: [{ eventId: "event-1", reason: "human-confirmed" }],
      },
      {
        version: "updated",
        satisfied: false,
        criteria: [{ eventId: "event-1" }, { eventId: null, status: "not-checked" }],
      },
    ]);
    expect(evidenceReport(report)).toEqual(result);
  });

  it("rejects empty, ambiguous and mismatched verification manifests", () => {
    expect(() => evidenceReport({ version: 1 })).toThrow();
    expect(() => evidenceReport({ ...report, evidence: [evidence, evidence] })).toThrow();
    expect(() => evidenceReport({ ...report, evidence: [evidence] })).toThrow();
    expect(() =>
      evidenceReport({ ...report, rubrics: [{ version: "v1", required: [item, item] }] }),
    ).toThrow();
  });
});
