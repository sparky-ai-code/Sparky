import type { VcsStatusLocalResult } from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";

import { cacheLocalVcsStatus, localVcsStatusChanged } from "./vcsLocalStatusComparison.ts";

const createStatus = (count: number): VcsStatusLocalResult => ({
  isRepo: true,
  hasPrimaryRemote: true,
  isDefaultRef: false,
  refName: "local",
  hasWorkingTreeChanges: count > 0,
  workingTree: {
    files: Array.from({ length: count }, (_, index) => ({
      path: `src/file-${index}.ts`,
      insertions: 3,
      deletions: 2,
    })),
    insertions: count * 3,
    deletions: count * 2,
  },
});

describe("local VCS status comparison", () => {
  it("compares distinct snapshots, both sides of the file-list threshold, and changed metadata", () => {
    for (const count of [0, 31, 32, 200]) {
      const previous = cacheLocalVcsStatus(createStatus(count));
      expect(localVcsStatusChanged(previous, cacheLocalVcsStatus(createStatus(count)))).toBe(false);
      expect(localVcsStatusChanged(previous, cacheLocalVcsStatus(createStatus(count + 1)))).toBe(
        true,
      );
      expect(
        localVcsStatusChanged(
          previous,
          cacheLocalVcsStatus({
            ...createStatus(count),
            refName: "after",
          }),
        ),
      ).toBe(true);
    }
  });

  it("compares ordered paths and each file count even when totals are unchanged", () => {
    const base = createStatus(64);
    const previous = cacheLocalVcsStatus(base);
    const files = base.workingTree.files;
    const first = files[0]!;
    for (const changedFiles of [
      [files[1]!, first, ...files.slice(2)],
      [{ ...first, insertions: 4 }, ...files.slice(1)],
      [{ ...first, deletions: 5 }, ...files.slice(1)],
      [{ ...first, path: "renamed.ts" }, ...files.slice(1)],
    ]) {
      expect(
        localVcsStatusChanged(
          previous,
          cacheLocalVcsStatus({
            ...base,
            workingTree: { ...base.workingTree, files: changedFiles },
          }),
        ),
      ).toBe(true);
    }
    expect(previous.fingerprint).not.toContain(first.path);
    expect(localVcsStatusChanged(null, previous)).toBe(true);
  });
});
