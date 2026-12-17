import type { VcsRef } from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";

import { buildGitRefPage } from "./gitRefPage.ts";

const localRef = (name: string, fields?: Partial<VcsRef>): VcsRef => ({
  name,
  current: false,
  isDefault: false,
  isRemote: false,
  worktreePath: null,
  ...fields,
});

const remoteRef = (name: string, fields?: Partial<VcsRef>): VcsRef =>
  localRef(name, { isRemote: true, remoteName: "origin", ...fields });

describe("buildGitRefPage", () => {
  const main = localRef("main", { isDefault: true });
  const current = localRef("temp/current", { current: true, worktreePath: "/repo/temp" });
  const branchA = localRef("feature/a");
  const branchZ = localRef("feature/z");
  const remoteA = remoteRef("origin/feature/a");
  const remoteDefault = remoteRef("origin/main", { isDefault: true });
  const remoteC = remoteRef("origin/feature/c");
  const remoteZ = remoteRef("upstream/feature/z", { remoteName: "upstream" });
  const local = [branchZ, main, current, branchA];
  const remote = [remoteZ, remoteC, remoteA, remoteDefault];
  const recency = new Map([
    [branchZ.name, 27],
    [branchA.name, 20],
    [remoteC.name, 97],
    [remoteZ.name, 97],
  ]);

  it("preserves current/default priority, local-first groups, recency, and name ties", () => {
    const page = buildGitRefPage(local, remote, recency, { includeMatchingRemoteRefs: true });
    expect(page.refs).toEqual([
      current,
      main,
      remoteDefault,
      branchZ,
      branchA,
      remoteC,
      remoteZ,
      remoteA,
    ]);
    expect(page.totalCount).toBe(8);
    expect(page.nextCursor).toBeNull();
    expect(page.refs[0]).toBe(current);
    expect(local[0]).toBe(branchZ);
    expect(remote[0]).toBe(remoteZ);
  });

  it("suppresses origin matches using all locals even if a query excludes those locals", () => {
    const page = buildGitRefPage(local, remote, recency, {
      query: "FEATURE/",
      refKind: "remote",
      cursor: 1,
      limit: 1,
    });
    expect(page).toEqual({ refs: [remoteZ], totalCount: 2, nextCursor: null });
    expect(buildGitRefPage(local, remote, recency, { query: "ORIGIN/FEATURE/A" })).toEqual({
      refs: [],
      totalCount: 0,
      nextCursor: null,
    });
  });

  it("limits filtered results without changing the total or later pages", () => {
    expect(buildGitRefPage(local, remote, recency, { query: "feature", limit: 2 })).toEqual({
      refs: [branchZ, branchA],
      totalCount: 4,
      nextCursor: 2,
    });
    expect(buildGitRefPage(local, remote, recency, { query: "feature", cursor: 5 })).toEqual({
      refs: [],
      totalCount: 4,
      nextCursor: null,
    });
  });
});
