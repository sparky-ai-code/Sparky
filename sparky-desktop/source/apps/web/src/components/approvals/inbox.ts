import type {
  EnvironmentProject,
  EnvironmentThread,
  EnvironmentThreadShell,
} from "@sparky/client-runtime/state/shell";
import type { EnvironmentId, ScopedThreadRef } from "@sparky/contracts";
import { derivePendingApprovalRecords, type PendingApprovalRecord } from "../../session-logic";

type Project = Pick<EnvironmentProject, "id" | "environmentId" | "title">;
type Shell = Pick<
  EnvironmentThreadShell,
  | "id"
  | "environmentId"
  | "projectId"
  | "title"
  | "branch"
  | "hidden"
  | "archivedAt"
  | "hasPendingApprovals"
  | "updatedAt"
>;
type Detail = Pick<
  EnvironmentThread,
  | "id"
  | "environmentId"
  | "projectId"
  | "archivedAt"
  | "deletedAt"
  | "updatedAt"
  | "activities"
  | "hiddenTurnIds"
  | "pendingTurnHidden"
> & {
  messages: ReadonlyArray<Pick<EnvironmentThread["messages"][number], "hidden" | "turnId">>;
};

export const ACTION_LABELS = {
  command: "Command",
  "file-change": "File change",
  "file-read": "File read",
  tool: "Tool",
} satisfies Record<PendingApprovalRecord["requestKind"], string>;

export interface ApprovalWorker {
  shell: Shell;
  ref: ScopedThreadRef;
  projectKey: string;
  project: string;
  environment: string;
}

export interface ApprovalTarget {
  ref: ScopedThreadRef;
  key: string;
}

export interface ApprovalRow {
  target: ApprovalTarget;
  projectKey: string;
  project: string;
  environment: string;
  worker: string;
  branch: string | null;
  kind: PendingApprovalRecord["requestKind"];
  position: number;
  createdAt: string;
}

/** Only use project memberships and visible shells already granted by the server.
 * No discovery by bare thread ID, no hidden Commander subscriptions. */
export function waitingWorkers(
  projects: ReadonlyArray<Project>,
  shells: ReadonlyArray<Shell>,
  liveEnvironments: ReadonlyMap<EnvironmentId, string>,
): ApprovalWorker[] {
  const visible = new Map(
    projects.map((project) => [JSON.stringify([project.environmentId, project.id]), project.title]),
  );
  const workers: ApprovalWorker[] = [];
  for (const shell of shells) {
    if (!shell.hasPendingApprovals || shell.hidden || shell.archivedAt !== null) continue;
    const environment = liveEnvironments.get(shell.environmentId);
    const projectKey = JSON.stringify([shell.environmentId, shell.projectId]);
    const project = visible.get(projectKey);
    if (environment === undefined || project === undefined) continue;
    workers.push({
      shell,
      ref: { environmentId: shell.environmentId, threadId: shell.id },
      projectKey,
      project,
      environment,
    });
  }
  return workers;
}

// A shell and detail arrive on separate streams. In particular a cached detail
// must not become actionable when a newer shell arrives after a reconnect.
export function currentApprovals(
  shell: Shell | null,
  detail: Detail | null,
  live: boolean,
): PendingApprovalRecord[] | null {
  if (
    !live ||
    shell === null ||
    shell.hidden ||
    shell.archivedAt !== null ||
    detail === null ||
    detail.archivedAt !== null ||
    detail.deletedAt !== null ||
    detail.environmentId !== shell.environmentId ||
    detail.id !== shell.id ||
    detail.projectId !== shell.projectId ||
    detail.updatedAt !== shell.updatedAt ||
    detail.pendingTurnHidden
  )
    return null;

  if (!shell.hasPendingApprovals) return [];
  const hidden = new Set(detail.hiddenTurnIds);
  for (const message of detail.messages) {
    if (message.hidden && message.turnId !== null) hidden.add(message.turnId);
  }
  // Resolve the full lifecycle first, then suppress private prompts. Filtering
  // resolution events first could revive a request closed by another turn.
  return derivePendingApprovalRecords(detail.activities).filter(
    (record) => record.turnId === null || !hidden.has(record.turnId),
  );
}

/** Navigation only. No command, raw detail, workspace path or decision crosses the boundary. */
export function approvalKey(
  shell: Pick<Shell, "environmentId" | "id" | "projectId">,
  request: PendingApprovalRecord,
): string {
  return JSON.stringify([
    shell.environmentId,
    shell.projectId,
    shell.id,
    request.turnId,
    request.requestId,
    request.eventId,
    request.createdAt,
    request.requestKind,
  ]);
}

export function inboxRows(
  worker: ApprovalWorker,
  requests: ReadonlyArray<PendingApprovalRecord>,
): ApprovalRow[] {
  return requests.map((request, index) => ({
    target: { ref: worker.ref, key: approvalKey(worker.shell, request) },
    projectKey: worker.projectKey,
    project: worker.project,
    environment: worker.environment,
    branch: worker.shell.branch,
    worker: worker.shell.title,
    kind: request.requestKind,
    position: index + 1,
    createdAt: request.createdAt,
  }));
}

export function filterInbox(
  rows: ReadonlyArray<ApprovalRow>,
  projectKey: string,
  action: string,
): ApprovalRow[] {
  return rows
    .filter(
      (row) => (!projectKey || row.projectKey === projectKey) && (!action || row.kind === action),
    )
    .sort(
      (a, b) => a.createdAt.localeCompare(b.createdAt) || a.target.key.localeCompare(b.target.key),
    );
}

export function selectApproval(
  thread: Pick<Shell, "environmentId" | "id" | "projectId"> | null,
  requests: ReadonlyArray<PendingApprovalRecord>,
  target: ApprovalTarget | null,
) {
  const first = requests[0] ?? null;
  const scopedTarget =
    thread &&
    target?.ref.environmentId === thread.environmentId &&
    target.ref.threadId === thread.id
      ? target
      : null;
  if (!thread || !scopedTarget) return { active: first, replaced: false };
  const selected = requests.find((request) => approvalKey(thread, request) === scopedTarget.key);
  // Never silently transfer consent to the next item after a late navigation.
  return { active: selected ?? first, replaced: !selected };
}

export function canAnswerApproval(
  current: ReadonlyArray<PendingApprovalRecord> | null,
  selected: PendingApprovalRecord,
): boolean {
  return (
    current?.some(
      (request) =>
        request.requestId === selected.requestId &&
        request.eventId === selected.eventId &&
        request.turnId === selected.turnId &&
        request.createdAt === selected.createdAt &&
        request.requestKind === selected.requestKind &&
        request.detail === selected.detail,
    ) === true
  );
}

// A synchronized empty set is authoritative. Unknown data must not be mistaken
// for an empty set, or the composer would let a draft through while offline.
export function reconcileApprovals(
  visible: PendingApprovalRecord[],
  current: ReadonlyArray<PendingApprovalRecord> | null,
): PendingApprovalRecord[] {
  if (current === null) return visible;
  return visible.filter((request) => canAnswerApproval(current, request));
}
