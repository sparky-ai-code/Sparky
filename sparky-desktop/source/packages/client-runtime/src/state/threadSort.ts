import type { ProjectId } from "@sparky/contracts";
import type { SidebarProjectSortOrder, SidebarThreadSortOrder } from "@sparky/contracts/settings";
import * as Order from "effect/Order";

export interface ThreadSortInput {
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly latestUserMessageAt?: string | null;
  readonly messages?: ReadonlyArray<{
    readonly createdAt: string;
    readonly role: string;
  }>;
}

export function toSortableTimestamp(iso: string | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function getFirstSortableTimestamp(...values: Array<string | null | undefined>): number | null {
  for (const value of values) {
    const timestamp = toSortableTimestamp(value ?? undefined);
    if (timestamp !== null) {
      return timestamp;
    }
  }

  return null;
}

function getLatestUserMessageTimestamp(thread: ThreadSortInput): number {
  if (thread.latestUserMessageAt) {
    const latestUserMessageTimestamp = toSortableTimestamp(thread.latestUserMessageAt);
    if (latestUserMessageTimestamp !== null) {
      return latestUserMessageTimestamp;
    }
  }

  let latestUserMessageTimestamp: number | null = null;

  for (const message of thread.messages ?? []) {
    if (message.role !== "user") continue;
    const messageTimestamp = toSortableTimestamp(message.createdAt);
    if (messageTimestamp === null) continue;
    latestUserMessageTimestamp =
      latestUserMessageTimestamp === null
        ? messageTimestamp
        : Math.max(latestUserMessageTimestamp, messageTimestamp);
  }

  if (latestUserMessageTimestamp !== null) {
    return latestUserMessageTimestamp;
  }

  return getFirstSortableTimestamp(thread.updatedAt, thread.createdAt) ?? Number.NEGATIVE_INFINITY;
}

export function getThreadSortTimestamp(
  thread: ThreadSortInput,
  sortOrder: SidebarThreadSortOrder | Exclude<SidebarProjectSortOrder, "manual">,
): number {
  if (sortOrder === "created_at") {
    return (
      getFirstSortableTimestamp(thread.createdAt, thread.updatedAt) ?? Number.NEGATIVE_INFINITY
    );
  }
  return getLatestUserMessageTimestamp(thread);
}

function compareThreadKeys(
  leftTimestamp: number,
  leftId: string,
  rightTimestamp: number,
  rightId: string,
): number {
  // Invalid timestamps both sort at -Infinity and still need the ID tie-break.
  return leftTimestamp === rightTimestamp
    ? Order.String(rightId, leftId)
    : rightTimestamp - leftTimestamp;
}

export function sortThreads<T extends { readonly id: string } & ThreadSortInput>(
  threads: readonly T[],
  sortOrder: SidebarThreadSortOrder,
): T[] {
  if (threads.length < 2) return [...threads];

  // Extract once per entry: the timestamp fallback can scan the entire message history.
  const ranked = threads.map((thread) => ({
    thread,
    timestamp: getThreadSortTimestamp(thread, sortOrder),
  }));
  ranked.sort((left, right) =>
    compareThreadKeys(left.timestamp, left.thread.id, right.timestamp, right.thread.id),
  );
  return ranked.map(({ thread }) => thread);
}

export function getLatestThreadForProject<
  T extends {
    readonly id: string;
    readonly projectId: ProjectId;
    readonly archivedAt: string | null;
  } & ThreadSortInput,
>(threads: readonly T[], projectId: ProjectId, sortOrder: SidebarThreadSortOrder): T | null {
  let latest: T | null = null;
  let latestTimestamp: number | undefined;
  for (const thread of threads) {
    if (thread.projectId !== projectId || thread.archivedAt !== null) continue;
    if (latest === null) {
      latest = thread;
      continue;
    }
    latestTimestamp ??= getThreadSortTimestamp(latest, sortOrder);
    const timestamp = getThreadSortTimestamp(thread, sortOrder);
    if (compareThreadKeys(timestamp, thread.id, latestTimestamp, latest.id) < 0) {
      latest = thread;
      latestTimestamp = timestamp;
    }
  }
  return latest;
}
