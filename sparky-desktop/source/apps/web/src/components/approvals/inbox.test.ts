import {
  EnvironmentId,
  EventId,
  ProjectId,
  ThreadId,
  TurnId,
  type OrchestrationThreadActivity,
} from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";
import { derivePendingApprovalRecords } from "../../session-logic";
import {
  canAnswerApproval,
  currentApprovals,
  filterInbox,
  inboxRows,
  reconcileApprovals,
  selectApproval,
  waitingWorkers,
} from "./inbox";

const env = EnvironmentId.make("office");
const remote = EnvironmentId.make("remote");
const project = { id: ProjectId.make("p"), title: "Example", environmentId: env };
const shell = {
  environmentId: env,
  projectId: project.id,
  id: ThreadId.make("worker"),
  title: "Review",
  branch: "preview",
  updatedAt: "2026-04-03T12:00:00Z",
  archivedAt: null,
  hasPendingApprovals: true,
};
const labels = new Map([
  [env, "Office"],
  [remote, "Remote"],
]);
const opening = (i: number): OrchestrationThreadActivity => ({
  id: EventId.make("event-" + i),
  turnId: TurnId.make("turn"),
  tone: "approval",
  kind: "approval.requested",
  summary: "Not a safe summary",
  createdAt: "2026-04-03T10:00:0" + i + "Z",
  payload: {
    requestId: "request-" + i,
    requestKind: i === 1 ? "command" : "file-change",
    detail: "private-input",
  },
});
const detail = { ...shell, messages: [], deletedAt: null, activities: [opening(1), opening(2)] };
const workers = waitingWorkers([project], [shell], labels);
const pending = derivePendingApprovalRecords(detail.activities);

describe("approval inbox scope", () => {
  it("does not join a project with a same-id worker on another machine", () => {
    expect(waitingWorkers([project], [{ ...shell, environmentId: remote }], labels)).toEqual([]);
  });
  it("omits archived, hidden and non-blocked workers before subscribing", () => {
    expect(
      waitingWorkers(
        [project],
        [
          { ...shell, archivedAt: shell.updatedAt },
          { ...shell, hidden: true },
          { ...shell, hasPendingApprovals: false },
        ],
        labels,
      ),
    ).toEqual([]);
  });
  it("does not list a stale shell while its environment reconnects", () => {
    expect(waitingWorkers([project], [shell], new Map())).toEqual([]);
  });
  it("keeps twenty lookalike requests on twelve workers distinct without copying inputs", () => {
    const fleet = waitingWorkers(
      [project],
      Array.from({ length: 12 }, (_, i) => ({
        ...shell,
        id: ThreadId.make("worker-" + i),
      })),
      labels,
    );
    const rows = fleet.flatMap((worker, index) =>
      inboxRows(worker, pending.slice(0, index < 8 ? 2 : 1)),
    );
    expect(new Set(rows.map((row) => row.target.key)).size).toBe(20);
    expect(JSON.stringify(rows)).not.toContain("private-input");
    expect(JSON.stringify(rows)).not.toContain("Not a safe summary");
  });
  it("intersects action and scoped project filters without changing source order", () => {
    const fleet = waitingWorkers(
      [project, { ...project, environmentId: remote }],
      [shell, { ...shell, environmentId: remote }],
      labels,
    );
    const rows = fleet.flatMap((worker) => inboxRows(worker, pending));
    const match = filterInbox(rows, fleet[1]!.projectKey, "file-change");
    expect(match).toEqual([rows[3]]);
    expect(filterInbox(rows, "", "").map((row) => row.position)).toEqual([1, 1, 2, 2]);
    expect(rows.map((row) => row.position)).toEqual([1, 2, 1, 2]);
  });
  it("shows the actual branch and environment for the same request on two checkouts", () => {
    const fleet = waitingWorkers(
      [project, { ...project, environmentId: remote }],
      [shell, { ...shell, environmentId: remote, branch: "release" }],
      labels,
    );
    expect(
      fleet.map((worker) => {
        const row = inboxRows(worker, pending)[0]!;
        return [row.environment, row.branch];
      }),
    ).toEqual([
      ["Office", "preview"],
      ["Remote", "release"],
    ]);
  });
});

describe("approval freshness", () => {
  it("selects the requested second prompt without redirecting a different worker", () => {
    const choice = inboxRows(workers[0]!, pending)[1]!.target;
    expect(selectApproval(shell, pending, choice)).toEqual({ active: pending[1], replaced: false });
    expect(selectApproval({ ...shell, environmentId: remote }, pending, choice).active).toBe(
      pending[0],
    );
  });
  it("requires another deliberate review when the selected event is replaced under the same ID", () => {
    const choice = inboxRows(workers[0]!, pending)[0]!.target;
    const replacement = { ...pending[0]!, eventId: EventId.make("reissued") };
    expect(selectApproval(shell, [replacement], choice).replaced).toBe(true);
    expect(canAnswerApproval([replacement], pending[0]!)).toBe(false);
  });
  it("refuses a changed target or changed turn even under an unchanged request ID", () => {
    const original = pending[0]!;
    expect(canAnswerApproval([{ ...original, detail: "new target" }], original)).toBe(false);
    expect(canAnswerApproval([{ ...original, turnId: TurnId.make("other") }], original)).toBe(
      false,
    );
    expect(canAnswerApproval(pending, original)).toBe(true);
  });
  it("does not treat cached or lagging details as current on reconnect", () => {
    expect(currentApprovals(shell, detail, false)).toBeNull();
    expect(
      currentApprovals(shell, { ...detail, updatedAt: "2026-04-02T00:00:00Z" }, true),
    ).toBeNull();
    expect(currentApprovals(shell, null, true)).toBeNull();
    expect(currentApprovals({ ...shell, hasPendingApprovals: false }, detail, true)).toEqual([]);
  });
  it("rejects detail from a different project, thread, environment or deleted worker", () => {
    for (const patch of [
      { environmentId: remote },
      { projectId: ProjectId.make("other") },
      { id: ThreadId.make("other") },
      { deletedAt: shell.updatedAt },
    ]) {
      expect(currentApprovals(shell, { ...detail, ...patch }, true)).toBeNull();
    }
  });
  it("does not surface internal Commander turns identified by stream or message", () => {
    const hidden = TurnId.make("turn");
    expect(currentApprovals(shell, { ...detail, hiddenTurnIds: [hidden] }, true)).toEqual([]);
    expect(
      currentApprovals(shell, { ...detail, messages: [{ hidden: true, turnId: hidden }] }, true),
    ).toEqual([]);
    expect(currentApprovals(shell, { ...detail, pendingTurnHidden: true }, true)).toBeNull();
  });
  it("retires a resolved request even if a hidden turn carried the resolution", () => {
    const hidden = TurnId.make("internal");
    const resolution = {
      ...opening(3),
      turnId: hidden,
      kind: "approval.resolved",
      payload: { requestId: "request-2" },
    };
    const open = currentApprovals(
      shell,
      {
        ...detail,
        hiddenTurnIds: [hidden],
        activities: [resolution, ...detail.activities],
      },
      true,
    );
    expect(open).toEqual([pending[0]]);
    expect(canAnswerApproval(open, pending[1]!)).toBe(false);
  });
});

describe("approval reconciliation", () => {
  it("keeps separator-containing environment and project IDs disjoint", () => {
    const local = { ...project, id: ProjectId.make("branch:p") };
    const other = EnvironmentId.make("office:branch");
    expect(
      waitingWorkers([local], [{ ...shell, environmentId: other }], new Map([[other, "Other"]])),
    ).toEqual([]);
  });
  it("retires cached prompts only after matching shell and detail confirm an empty set", () => {
    const closed = { ...shell, hasPendingApprovals: false };
    expect(reconcileApprovals(pending, currentApprovals(closed, detail, false))).toEqual(pending);
    expect(reconcileApprovals(pending, currentApprovals(closed, detail, true))).toEqual([]);
  });
  it("intersects verified events with the visible chat without resurrecting a hidden event", () => {
    expect(reconcileApprovals([pending[0]!], pending)).toEqual([pending[0]]);
    expect(reconcileApprovals(pending, [pending[1]!])).toEqual([pending[1]]);
    expect(
      reconcileApprovals(pending, [{ ...pending[0]!, eventId: EventId.make("reissued") }]),
    ).toEqual([]);
  });
});
