import { describe, expect, it } from "vite-plus/test";

import { checkCreateGroupDraft, toggleSelectedId } from "./commanderGroupForm";

describe("checkCreateGroupDraft", () => {
  it("rejects a blank name", () => {
    expect(checkCreateGroupDraft({ name: "   ", commanderIds: [] }).ok).toBe(false);
  });

  it("trims the name and drops duplicate members", () => {
    expect(checkCreateGroupDraft({ name: "  Team  ", commanderIds: ["a", "a", "b"] })).toEqual({
      ok: true,
      input: { name: "Team", commanderIds: ["a", "b"] },
    });
  });

  it("allows an empty member list", () => {
    expect(checkCreateGroupDraft({ name: "Solo", commanderIds: [] }).ok).toBe(true);
  });
});

describe("toggleSelectedId", () => {
  it("adds then removes an id without mutating the input", () => {
    const start = new Set<string>(["a"]);
    const added = toggleSelectedId(start, "b");
    expect([...added]).toEqual(["a", "b"]);
    expect([...start]).toEqual(["a"]);
    expect([...toggleSelectedId(added, "a")]).toEqual(["b"]);
  });
});
