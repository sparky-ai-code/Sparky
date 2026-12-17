import { describe, expect, it } from "vite-plus/test";

import { parseRemoteNames, parseRemoteRefWithRemoteNames } from "./remoteRefs.ts";

describe("parseRemoteRefWithRemoteNames", () => {
  it("preserves caller ordering for overlapping and slash-delimited remote names", () => {
    const raw = " origin/team/topic/name ";
    expect(parseRemoteRefWithRemoteNames(raw, parseRemoteNames("origin\norigin/team\n"))).toEqual({
      remoteRef: "origin/team/topic/name",
      remoteName: "origin/team",
      branchName: "topic/name",
    });
    expect(parseRemoteRefWithRemoteNames(raw, ["origin", "origin/team"])).toEqual({
      remoteRef: "origin/team/topic/name",
      remoteName: "origin",
      branchName: "team/topic/name",
    });
  });

  it("requires a literal slash at the remote boundary and a nonempty branch", () => {
    expect(parseRemoteRefWithRemoteNames("originOther/topic", ["origin"])).toBeNull();
    expect(parseRemoteRefWithRemoteNames("origin/  ", ["origin"])).toBeNull();
    expect(parseRemoteRefWithRemoteNames("origin", ["origin"])).toBeNull();
    expect(parseRemoteRefWithRemoteNames("réseau/   détail  ", ["réseau"])).toEqual({
      remoteRef: "réseau/   détail",
      remoteName: "réseau",
      branchName: "détail",
    });
  });
});
