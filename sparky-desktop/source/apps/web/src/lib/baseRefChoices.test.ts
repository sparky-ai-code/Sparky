import { describe, expect, it } from "vite-plus/test";
import type { VcsRef } from "@sparky/contracts";
import { buildBaseRefChoices, filterBaseRefChoices } from "./baseRefChoices";

function ref(name: string, remoteName?: string): VcsRef {
  return {
    name,
    current: false,
    isDefault: false,
    isRemote: remoteName !== undefined,
    ...(remoteName ? { remoteName } : {}),
    worktreePath: null,
  };
}

describe("buildBaseRefChoices", () => {
  it("pairs matching local and remote branches and prefers origin", () => {
    const choices = buildBaseRefChoices(
      [ref("main")],
      [ref("upstream/main", "upstream"), ref("origin/main", "origin")],
    );

    expect(choices).toEqual([
      expect.objectContaining({
        label: "main",
        local: expect.objectContaining({ name: "main" }),
        remote: expect.objectContaining({ name: "origin/main" }),
      }),
      expect.objectContaining({
        label: "upstream/main",
        local: null,
        remote: expect.objectContaining({ name: "upstream/main" }),
      }),
    ]);
  });

  it("pairs each remote object once and preserves origin and fallback input order", () => {
    const localRefs = Array.from({ length: 5 }, () => ref("feature/tools"));
    const upstream = ref("upstream/feature/tools", "upstream");
    const fork = ref("fork/feature/tools", "fork");
    const firstOrigin = ref("origin/feature/tools", "origin");
    const secondOrigin = ref("origin/feature/tools", "origin");
    const extra = ref("refs/heads/unmatched", "upstream");
    const choices = buildBaseRefChoices(localRefs, [
      upstream,
      firstOrigin,
      fork,
      firstOrigin,
      extra,
      secondOrigin,
      upstream,
      extra,
    ]);

    expect(choices.map(({ remote }) => remote)).toEqual([
      firstOrigin,
      secondOrigin,
      upstream,
      fork,
      null,
      extra,
      extra,
    ]);
    expect(choices[0]?.remote).toBe(firstOrigin);
    expect(choices[1]?.remote).toBe(secondOrigin);
    expect(choices[6]?.remote).toBe(extra);
  });

  it("preserves full names whose declared remote prefix does not match", () => {
    const local = ref("branch/nested");
    const remote = ref("branch/nested", "upstream");
    const remoteWithoutPrefix = ref("different/nested", "upstream");
    const choices = buildBaseRefChoices([local, ref("nested")], [remoteWithoutPrefix, remote]);

    expect(choices.map(({ remote }) => remote)).toEqual([remote, null, remoteWithoutPrefix]);
  });

  it("does not consume repeated unmatched entries on a one-branch search", () => {
    const local = ref("main");
    const upstream = ref("upstream/main", "upstream");
    const origin = ref("origin/main", "origin");
    const extra = ref("origin/release", "origin");
    const choices = buildBaseRefChoices([local], [upstream, origin, extra, origin, extra]);
    expect(choices.map(({ remote }) => remote)).toEqual([origin, upstream, extra, extra]);
    expect(buildBaseRefChoices([], [extra, extra]).map(({ remote }) => remote)).toEqual([
      extra,
      extra,
    ]);
  });
});

describe("filterBaseRefChoices", () => {
  it("filters stale server results against the current query", () => {
    const choices = buildBaseRefChoices(
      [ref("main"), ref("feature/search")],
      [ref("origin/main", "origin"), ref("origin/feature/search", "origin")],
    );

    expect(filterBaseRefChoices(choices, "SEARCH").map((choice) => choice.label)).toEqual([
      "feature/search",
    ]);
    expect(filterBaseRefChoices(choices, "origin/main").map((choice) => choice.label)).toEqual([
      "main",
    ]);
  });
});
