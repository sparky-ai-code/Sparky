import * as Order from "effect/Order";
import type { RepositoryIdentity } from "@sparky/contracts";

import { scopedProjectKey } from "./scopedEntities";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@sparky/client-runtime/state/models";

export interface RepositoryProjectGroup {
  readonly key: string;
  readonly project: EnvironmentProject;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly latestActivityAt: string;
}

export interface RepositoryGroup {
  readonly key: string;
  readonly title: string;
  readonly subtitle: string | null;
  readonly repositoryIdentity: RepositoryIdentity | null;
  readonly projectCount: number;
  readonly threadCount: number;
  readonly latestActivityAt: string;
  readonly projects: ReadonlyArray<RepositoryProjectGroup>;
}

interface RepositoryBucket {
  representative: EnvironmentProject;
  projects: RepositoryProjectGroup[];
  threadCount: number;
  latestActivityAt: string;
}

function sortByActivity<T>(entries: T[], activityAt: (entry: T) => string): T[] {
  if (entries.length < 2) {
    return entries;
  }
  // Numeric order preserves Order.Date's invalid-dates-last behavior without Date objects.
  return entries
    .map((entry) => ({ entry, time: Date.parse(activityAt(entry)) }))
    .sort((a, b) => Order.Number(b.time, a.time))
    .map(({ entry }) => entry);
}

function deriveRepositoryGroupKey(project: EnvironmentProject): string {
  return (
    project.repositoryIdentity?.canonicalKey ?? scopedProjectKey(project.environmentId, project.id)
  );
}

function deriveRepositoryTitle(project: EnvironmentProject): string {
  const identity = project.repositoryIdentity;
  return identity?.displayName ?? identity?.name ?? project.title;
}

function deriveRepositorySubtitle(identity: RepositoryIdentity | null | undefined): string | null {
  if (!identity) {
    return null;
  }
  if (identity.owner && identity.name) {
    return `${identity.owner}/${identity.name}`;
  }
  return identity.canonicalKey;
}

function deriveProjectLatestActivity(
  project: EnvironmentProject,
  threads: ReadonlyArray<EnvironmentThreadShell>,
): string {
  const latestThread = threads[0];
  return latestThread?.updatedAt ?? latestThread?.createdAt ?? project.updatedAt;
}

export function groupProjectsByRepository(input: {
  readonly projects: ReadonlyArray<EnvironmentProject>;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
}): ReadonlyArray<RepositoryGroup> {
  const threadsByProjectKey = new Map<string, EnvironmentThreadShell[]>();

  for (const thread of input.threads) {
    const key = scopedProjectKey(thread.environmentId, thread.projectId);
    const existing = threadsByProjectKey.get(key);
    if (existing) {
      existing.push(thread);
    } else {
      threadsByProjectKey.set(key, [thread]);
    }
  }

  const grouped = new Map<string, RepositoryBucket>();

  for (const project of input.projects) {
    const key = deriveRepositoryGroupKey(project);
    const projectKey = scopedProjectKey(project.environmentId, project.id);
    const threads = sortByActivity(
      threadsByProjectKey.get(projectKey) ?? [],
      (thread) => thread.updatedAt ?? thread.createdAt,
    );

    const latestActivityAt = deriveProjectLatestActivity(project, threads);
    const projectGroup: RepositoryProjectGroup = {
      key: projectKey,
      project,
      threads,
      latestActivityAt,
    };

    const existing = grouped.get(key);
    if (!existing) {
      grouped.set(key, {
        representative: project,
        projects: [projectGroup],
        threadCount: threads.length,
        latestActivityAt,
      });
      continue;
    }

    existing.projects.push(projectGroup);
    existing.threadCount += threads.length;
    if (!existing.representative.repositoryIdentity) {
      existing.representative = project;
    }
    if (Date.parse(latestActivityAt) > Date.parse(existing.latestActivityAt)) {
      existing.latestActivityAt = latestActivityAt;
    }
  }

  // Resolve metadata in input order, but sort each completed repository only once.
  const groups: RepositoryGroup[] = [];
  for (const [key, { representative, projects, threadCount, latestActivityAt }] of grouped) {
    groups.push({
      key,
      title: deriveRepositoryTitle(representative),
      subtitle: deriveRepositorySubtitle(representative.repositoryIdentity),
      repositoryIdentity: representative.repositoryIdentity ?? null,
      projectCount: projects.length,
      threadCount,
      latestActivityAt,
      projects: sortByActivity(projects, (entry) => entry.latestActivityAt),
    });
  }

  return sortByActivity(groups, (group) => group.latestActivityAt);
}
