import type { ContextMenuItem, ThreadGroup } from "@sparky/contracts";
import { findThreadGroupId } from "@sparky/shared/threadGroups";

// Custom MIME type for thread drags. Using a private type keeps text drops from
// other apps from being read as thread moves.
export const SIDEBAR_THREAD_DRAG_MIME = "application/x-sparky-thread-id";

// Drop-target id for the ungrouped list, so dropping there removes a thread from its group.
export const SIDEBAR_UNGROUPED_DROP_TARGET_ID = "__sparky_ungrouped__";

const MOVE_TO_GROUP_PREFIX = "thread-group-move:";
const REMOVE_FROM_GROUP_ID = "thread-group-remove";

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

/** Context-menu entries for moving a thread between groups. Empty when no groups exist. */
export function buildThreadGroupMenuItems(
  groups: readonly ThreadGroup[],
  threadId: string,
): ContextMenuItem[] {
  if (groups.length === 0) return [];
  const currentGroupId = findThreadGroupId(groups, threadId);
  const items: ContextMenuItem[] = groups
    .filter((group) => group.id !== currentGroupId)
    .map((group) => ({ id: `${MOVE_TO_GROUP_PREFIX}${group.id}`, label: `Move to ${group.name}` }));
  if (currentGroupId !== null) {
    items.push({ id: REMOVE_FROM_GROUP_ID, label: "Remove from group" });
  }
  return items;
}

export type ThreadGroupMenuAction =
  | { readonly type: "move"; readonly groupId: string }
  | { readonly type: "remove" };

export function parseThreadGroupMenuAction(clicked: string): ThreadGroupMenuAction | null {
  if (clicked === REMOVE_FROM_GROUP_ID) return { type: "remove" };
  if (clicked.startsWith(MOVE_TO_GROUP_PREFIX)) {
    return { type: "move", groupId: clicked.slice(MOVE_TO_GROUP_PREFIX.length) };
  }
  return null;
}
