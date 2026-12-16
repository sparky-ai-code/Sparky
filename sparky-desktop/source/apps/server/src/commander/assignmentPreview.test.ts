import { describe, expect, it } from "vite-plus/test";
import {
  previewAssignments,
  type AssignmentPreview,
  type AssignmentSnapshot,
} from "./assignmentPreview.ts";

const row = (assignmentId: string) => ({ assignmentId, title: "Review", scope: "api" });
const worker = (
  assignmentId: string,
  state: AssignmentSnapshot["state"] = "running",
): AssignmentSnapshot => ({
  assignmentId,
  workerId: "worker-" + assignmentId,
  attempt: 1,
  state,
});
function preview(
  plan: AssignmentPreview,
  ledger: AssignmentSnapshot[] = [],
  mode: "read-only" | "approval-required" | "edits" = "edits",
) {
  const result = previewAssignments(plan, ledger, mode);
  if (result.kind !== "preview") throw new Error(result.problem);
  return result;
}

describe("Commander assignment preview", () => {
  it("offers the fifth job when any earlier slot settles without waiting for the slowest", () => {
    const plan = { workerLimit: 4, rows: ["a", "b", "c", "d", "e"].map(row) };
    const initial = preview(plan);
    expect(initial.offered).toBe(4);
    expect(initial.rows.at(-1)?.state).toBe("queued");
    const ledger = ["a", "b", "c", "d"].map((id) => worker(id));
    expect(preview(plan, ledger).offered).toBe(0);
    ledger[0] = worker("a", "finished");
    const next = preview(plan, ledger);
    expect(next.offered).toBe(1);
    expect(next.rows.at(-1)?.state).toBe("candidate");
    expect(next.rows[3]?.state).toBe("running");
  });
  it("counts reservations outside the visible batch and respects a lower provider ceiling", () => {
    const plan = { workerLimit: 4, providerLimit: 2, rows: [row("x")] };
    const ledger = [worker("hidden"), worker("pending", "reserved")];
    expect(preview(plan, ledger)).toMatchObject({ slots: 0, offered: 0 });
    expect(preview({ ...plan, providerLimit: 0 }, [])).toMatchObject({ slots: 0, offered: 0 });
  });
  it("waits for every exact reviewed prerequisite and never accepts a stale or failed attempt", () => {
    const plan = { workerLimit: 4, rows: [{ ...row("integrate"), after: ["api", "ui"] }] };
    const api = worker("api", "finished");
    const ui = worker("ui", "finished");
    const ready = { ...plan, reviewed: [api, ui] };
    expect(preview(plan, [api, ui]).rows[0]).toMatchObject({
      state: "blocked",
      waitingFor: ["api", "ui"],
    });
    expect(preview({ ...plan, reviewed: [api, api] }, [api, ui]).rows[0]).toMatchObject({
      waitingFor: ["ui"],
    });
    expect(preview(ready, [api, worker("ui", "failed")]).rows[0]).toMatchObject({
      waitingFor: ["ui"],
    });
    expect(preview(ready, [api, { ...ui, attempt: 2 }]).rows[0]).toMatchObject({
      waitingFor: ["ui"],
    });
    expect(preview(ready, [api, { ...ui, workerId: "replacement" }]).rows[0]).toMatchObject({
      waitingFor: ["ui"],
    });
    expect(preview(ready, [api, ui]).rows[0]).toMatchObject({ state: "candidate" });
    expect(preview(ready, [api, ui, worker("integrate")]).offered).toBe(0);
  });
  it("rejects dependency cycles, self-links and duplicate row IDs instead of dropping work", () => {
    for (const rows of [
      [
        { ...row("a"), after: ["c"] },
        { ...row("b"), after: ["a"] },
        { ...row("c"), after: ["b"] },
      ],
      [{ ...row("self"), after: ["self"] }],
      [row("duplicate"), row("duplicate")],
    ])
      expect(previewAssignments({ workerLimit: 2, rows }, [], "edits").kind).toBe("invalid");
  });
  it("reports three exact interface overlaps without adding prerequisites or mutating input", () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({
      ...row("item-" + i),
      changes: ["Service" + i],
      consumes: [i < 3 ? "Service" + (i + 1) : "Other" + i],
    }));
    const result = preview({ workerLimit: 10, rows });
    expect(result.suggestions).toEqual(
      [0, 1, 2].map((i) => ({
        before: "item-" + (i + 1),
        after: "item-" + i,
        symbol: "Service" + (i + 1),
      })),
    );
    expect(result.offered).toBe(10);
    expect(rows.every((r) => !("after" in r))).toBe(true);
  });
  it("previews one hundred named rows, flags two incomplete scopes and attaches out-of-order outcomes by ID", () => {
    const rows = Array.from({ length: 100 }, (_, i) => ({
      ...row(String(i)),
      scope: i === 22 || i === 49 ? " " : "api",
    }));
    const result = preview({ workerLimit: 100, rows });
    expect(result.offered).toBe(98);
    expect(result.rows.filter((r) => r.state === "invalid").map((r) => r.assignmentId)).toEqual([
      "22",
      "49",
    ]);
    const ledger = rows
      .filter((r) => r.scope.trim())
      .map((r) => worker(r.assignmentId, "finished"))
      .toReversed();
    const retraced = preview({ workerLimit: 100, rows }, ledger);
    expect(retraced.counts.finished).toBe(98);
    expect(
      retraced.rows.every(
        (r) =>
          r.state === "invalid" || ("workerId" in r && r.workerId === "worker-" + r.assignmentId),
      ),
    ).toBe(true);
  });
  it("blocks edit candidates for a read-only source and preserves approval requirements on review", () => {
    const rows = Array.from({ length: 16 }, (_, i) => ({
      ...row(String(i)),
      requires: i < 14 ? ("edit" as const) : ("review" as const),
    }));
    const readOnly = preview({ workerLimit: 16, rows }, [], "read-only");
    expect(readOnly.offered).toBe(2);
    expect(readOnly.rows.filter((r) => r.state === "blocked")).toHaveLength(14);
    const approval = preview({ workerLimit: 16, rows }, [], "approval-required");
    expect(approval.rows.filter((r) => "needsApproval" in r && r.needsApproval)).toHaveLength(14);
  });
});

it("rejects an interface suggestion that would close a dependency cycle when applied", () => {
  const producer = { ...row("a"), changes: ["User.id"], after: ["b"] };
  const consumer = { ...row("b"), consumes: ["User.id"] };
  const plan = { workerLimit: 2, rows: [producer, consumer] };
  expect(preview(plan).suggestions).toEqual([{ before: "a", after: "b", symbol: "User.id" }]);
  const reviewed = { ...plan, rows: [producer, { ...consumer, after: ["a"] }] };
  expect(previewAssignments(reviewed, [], "edits")).toMatchObject({
    kind: "invalid",
    problem: expect.stringContaining("cycle"),
  });
});

it("reconciles all states for 150 project assignments even with no preview rows", () => {
  const ledger = Array.from({ length: 150 }, (_, i) =>
    worker(String(i), i < 50 ? "finished" : i < 90 ? "running" : i < 120 ? "failed" : "reserved"),
  );
  expect(preview({ workerLimit: 80, rows: [] }, ledger)).toMatchObject({
    counts: { finished: 50, running: 40, failed: 30, reserved: 30 },
    slots: 10,
    offered: 0,
    rows: [],
  });
});
