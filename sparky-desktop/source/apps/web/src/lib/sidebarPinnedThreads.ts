import { scopedThreadKey, scopeThreadRef } from "@sparky/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@sparky/contracts";
import type { SidebarThreadSortOrder } from "@sparky/contracts/settings";

import { sortThreads, type ThreadSortInput } from "./threadSort";

type PinnableThread = ThreadSortInput & {
  readonly id: ThreadId;
  readonly environmentId: EnvironmentId;
};

export function sortThreadsWithPinned<T extends PinnableThread>(
  threads: readonly T[],
  sortOrder: SidebarThreadSortOrder,
  pinnedThreadKeys: readonly string[],
): T[] {
  const sorted = sortThreads(threads, sortOrder);
  if (sorted.length < 2 || pinnedThreadKeys.length === 0) return sorted;

  const rankByKey = new Map<string, number>();
  for (let index = 0; index < pinnedThreadKeys.length; index += 1) {
    rankByKey.set(pinnedThreadKeys[index]!, index);
  }

  // Preserve the existing chronological tie-break, including duplicate scoped
  // keys. Only pinned entries need a second ordering pass.
  const pinned: Array<{ readonly rank: number; readonly thread: T }> = [];
  let unpinnedCount = 0;
  for (const thread of sorted) {
    const rank = rankByKey.get(scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)));
    if (rank === undefined) {
      sorted[unpinnedCount++] = thread;
    } else {
      pinned.push({ rank, thread });
    }
  }
  if (pinned.length === 0) return sorted;

  pinned.sort((left, right) => left.rank - right.rank);
  sorted.copyWithin(pinned.length, 0, unpinnedCount);
  for (let index = 0; index < pinned.length; index += 1) {
    sorted[index] = pinned[index]!.thread;
  }
  return sorted;
}
