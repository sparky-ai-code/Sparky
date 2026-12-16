import type { VcsStatusLocalResult } from "@sparky/contracts";

const FILE_LIST_COMPARE_THRESHOLD = 32;

export interface CachedLocalVcsStatus {
  readonly fingerprint: string;
  readonly value: VcsStatusLocalResult;
  readonly compareFileList: boolean;
}

export function cacheLocalVcsStatus(value: VcsStatusLocalResult): CachedLocalVcsStatus {
  if (value.workingTree.files.length < FILE_LIST_COMPARE_THRESHOLD) {
    return { fingerprint: JSON.stringify(value), value, compareFileList: false };
  }
  // Keep the small metadata fingerprint and the original ordered file rows,
  // rather than retaining a second serialized copy of a large worktree.
  const { workingTree, ...status } = value;
  const { files: _files, ...totals } = workingTree;
  return {
    fingerprint: JSON.stringify({ ...status, workingTree: totals }),
    value,
    compareFileList: true,
  };
}

export function localVcsStatusChanged(
  previous: CachedLocalVcsStatus | null,
  next: CachedLocalVcsStatus,
): boolean {
  if (
    previous === null ||
    previous.compareFileList !== next.compareFileList ||
    previous.fingerprint !== next.fingerprint
  ) {
    return true;
  }
  if (!next.compareFileList) return false;

  const before = previous.value.workingTree.files;
  const after = next.value.workingTree.files;
  if (before === after) return false;
  if (before.length !== after.length) return true;
  for (let index = 0; index < before.length; index += 1) {
    const left = before[index]!;
    const right = after[index]!;
    if (
      left.path !== right.path ||
      left.insertions !== right.insertions ||
      left.deletions !== right.deletions
    ) {
      return true;
    }
  }
  return false;
}
