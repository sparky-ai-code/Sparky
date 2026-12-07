import type { ThreadGroup } from "@sparky/contracts";

export interface SidebarThreadGroupView<TThread> {
  readonly group: ThreadGroup;
  readonly threads: readonly TThread[];
}

/**
 * Splits threads into the ones in no group and one bucket per group, in stored
 * group order. Archived threads are dropped here, as the rest of the sidebar
 * already drops them. A thread listed in several groups stays in the first.
 */
export function partitionSidebarThreadsByThreadGroup<
  TThread extends { readonly id: string; readonly archivedAt: unknown },
>(
  threads: readonly TThread[],
  groups: readonly ThreadGroup[],
): {
  readonly ungroupedThreads: TThread[];
  readonly groupViews: SidebarThreadGroupView<TThread>[];
} {
  const groupIdByThreadId = new Map<string, string>();
  for (const group of groups) {
    for (const threadId of group.threadIds) {
      if (!groupIdByThreadId.has(threadId)) groupIdByThreadId.set(threadId, group.id);
    }
  }
  const threadsByGroupId = new Map<string, TThread[]>();
  const ungroupedThreads: TThread[] = [];
  for (const thread of threads) {
    const groupId = groupIdByThreadId.get(thread.id);
    if (groupId === undefined) {
      ungroupedThreads.push(thread);
      continue;
    }
    if (thread.archivedAt !== null) continue;
    const bucket = threadsByGroupId.get(groupId);
    if (bucket) bucket.push(thread);
    else threadsByGroupId.set(groupId, [thread]);
  }
  return {
    ungroupedThreads,
    groupViews: groups.map((group) => ({
      group,
      threads: threadsByGroupId.get(group.id) ?? [],
    })),
  };
}
