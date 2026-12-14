import type { ArchivedSnapshotEntry } from "@sparky/client-runtime/state/threads";
import {
  EnvironmentId,
  type OrchestrationProjectShell,
  type OrchestrationThreadShell,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
} from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";
import { groupArchivedThreads } from "./ArchivedItemsPanel.logic";

const createdAt = "2026-06-01T00:00:00.000Z";
const project: OrchestrationProjectShell = {
  id: ProjectId.make("shared"),
  title: "Work",
  workspaceRoot: "/work",
  defaultModelSelection: null,
  scripts: [],
  createdAt,
  updatedAt: createdAt,
};
const thread: OrchestrationThreadShell = {
  id: ThreadId.make("a"),
  projectId: project.id,
  title: "Thread",
  modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" },
  runtimeMode: "full-access",
  interactionMode: "default",
  branch: null,
  worktreePath: null,
  latestTurn: null,
  createdAt,
  updatedAt: createdAt,
  archivedAt: "2026-06-02T00:00:00.000Z",
  session: null,
  latestUserMessageAt: null,
  hasPendingApprovals: false,
  hasPendingUserInput: false,
  hasActionableProposedPlan: false,
};

function entry(
  environment: string,
  projects: ReadonlyArray<OrchestrationProjectShell>,
  threads: ReadonlyArray<OrchestrationThreadShell>,
): ArchivedSnapshotEntry {
  return {
    environmentId: EnvironmentId.make(environment),
    snapshot: { snapshotSequence: 1, projects, threads, updatedAt: createdAt },
  };
}

describe("groupArchivedThreads", () => {
  it("keeps project order and environment scope, skipping empty projects and orphan threads", () => {
    const empty = { ...project, id: ProjectId.make("empty") };
    const orphan = { ...thread, projectId: ProjectId.make("missing") };
    const result = groupArchivedThreads([
      entry("remote", [project, empty], [orphan, thread]),
      entry("local", [project], [thread]),
    ]);

    expect(result).toEqual(
      ["remote", "local"].map((environmentId) => ({
        project: { id: project.id, environmentId, name: "Work", cwd: "/work" },
        threads: [{ ...thread, environmentId }],
      })),
    );
    expect(groupArchivedThreads([entry("remote", [project], [])])).toEqual([]);
  });

  it("uses archive or creation date, descending ID, then stable input order without mutating snapshots", () => {
    const later = { ...thread, id: ThreadId.make("b") };
    const fallback = { ...thread, archivedAt: null, createdAt: "2026-06-03T00:00:00.000Z" };
    const tied = { ...thread, title: "Tied" };
    const input = Object.freeze([thread, tied, later, fallback]);
    const [group] = groupArchivedThreads([entry("local", [project], input)]);
    expect(group?.threads).toEqual(
      [fallback, later, thread, tied].map((row) => ({ ...row, environmentId: "local" })),
    );
    expect(group?.threads[2]?.modelSelection).toBe(thread.modelSelection);
    expect(thread).not.toHaveProperty("environmentId");
  });

  it("uses the last project metadata and includes rows from all snapshots of that environment", () => {
    const groups = groupArchivedThreads([
      entry("local", [], [thread]),
      entry("local", [project], [thread]),
      entry("local", [{ ...project, title: "Renamed" }], []),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.project.name).toBe("Renamed");
    expect(groups[0]?.threads).toHaveLength(2);
  });

  it("does not attach an orphan to another environment with a colliding display key", () => {
    const orphan = { ...thread, projectId: ProjectId.make("a:shared") };
    expect(
      groupArchivedThreads([entry("env", [], [orphan]), entry("env:a", [project], [])]),
    ).toEqual([]);
  });
});
