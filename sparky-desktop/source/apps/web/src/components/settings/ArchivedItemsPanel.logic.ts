import type { ArchivedSnapshotEntry } from "@sparky/client-runtime/state/threads";
import type { EnvironmentId, OrchestrationThreadShell, ProjectId } from "@sparky/contracts";

type ArchivedThread = OrchestrationThreadShell & { readonly environmentId: EnvironmentId };

interface ArchivedProject {
  readonly id: ProjectId;
  readonly environmentId: EnvironmentId;
  readonly name: string;
  readonly cwd: string;
}

export function groupArchivedThreads(snapshots: ReadonlyArray<ArchivedSnapshotEntry>) {
  const projects = new Map<string, ArchivedProject>();
  const byEnvironment = new Map<EnvironmentId, Map<ProjectId, ArchivedThread[]>>();

  for (const { environmentId, snapshot } of snapshots) {
    for (const { id, title, workspaceRoot } of snapshot.projects) {
      projects.set(`${environmentId}:${id}`, {
        id,
        environmentId,
        name: title,
        cwd: workspaceRoot,
      });
    }

    // Reuse buckets across snapshots, keeping environment and project IDs separate.
    const byProject = byEnvironment.get(environmentId) ?? new Map<ProjectId, ArchivedThread[]>();
    byEnvironment.set(environmentId, byProject);
    for (const thread of snapshot.threads) {
      const threads = byProject.get(thread.projectId);
      const row = { ...thread, environmentId };
      if (threads) {
        threads.push(row);
      } else {
        byProject.set(thread.projectId, [row]);
      }
    }
  }

  const groups = [];
  for (const project of projects.values()) {
    const threads = byEnvironment.get(project.environmentId)?.get(project.id);
    if (!threads) continue;
    threads.sort((left, right) => {
      const leftKey = left.archivedAt ?? left.createdAt;
      const rightKey = right.archivedAt ?? right.createdAt;
      return rightKey.localeCompare(leftKey) || right.id.localeCompare(left.id);
    });
    groups.push({ project, threads });
  }
  return groups;
}
