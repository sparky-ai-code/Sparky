import type { ThreadGroup } from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  createThreadGroup,
  deleteThreadGroup,
  findThreadGroupId,
  moveThreadToGroup,
  removeThreadFromGroups,
  renameThreadGroup,
} from "./threadGroups.ts";

const base: ThreadGroup[] = [
  { id: "g1", name: "Research", threadIds: ["t1", "t2"] },
  { id: "g2", name: "Ship", threadIds: ["t3"] },
];

describe("createThreadGroup", () => {
  it("creates a group with a trimmed, collapsed-whitespace name", () => {
    const result = createThreadGroup(base, { id: "g3", name: "  Bug   hunt " });
    expect(result).toMatchObject({
      ok: true,
      created: true,
      group: { id: "g3", name: "Bug hunt", threadIds: [] },
    });
    if (result.ok) expect(result.groups).toHaveLength(3);
  });

  it("returns the existing group when the name matches case-insensitively", () => {
    const result = createThreadGroup(base, { id: "gX", name: "research" });
    expect(result).toMatchObject({ ok: true, created: false, group: { id: "g1" } });
  });

  it("rejects empty names", () => {
    expect(createThreadGroup(base, { id: "g3", name: "   " })).toMatchObject({ ok: false });
  });
});

describe("renameThreadGroup", () => {
  it("renames a group", () => {
    const result = renameThreadGroup(base, "g2", "Launch");
    expect(result.ok && result.groups.find((g) => g.id === "g2")?.name).toBe("Launch");
  });

  it("refuses a name used by another group", () => {
    expect(renameThreadGroup(base, "g2", "RESEARCH")).toMatchObject({ ok: false });
  });

  it("allows keeping the same name on the same group", () => {
    expect(renameThreadGroup(base, "g1", "Research")).toMatchObject({ ok: true });
  });
});

describe("moveThreadToGroup", () => {
  it("moves a thread out of its old group into the target", () => {
    const result = moveThreadToGroup(base, "t1", "g2");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(findThreadGroupId(result.groups, "t1")).toBe("g2");
    expect(result.groups.find((g) => g.id === "g1")?.threadIds).toEqual(["t2"]);
  });

  it("does not duplicate a thread already in the target", () => {
    const result = moveThreadToGroup(base, "t3", "g2");
    expect(result.ok && result.groups.find((g) => g.id === "g2")?.threadIds).toEqual(["t3"]);
  });

  it("fails for an unknown group", () => {
    expect(moveThreadToGroup(base, "t1", "missing")).toMatchObject({ ok: false });
  });
});

describe("deleteThreadGroup and removeThreadFromGroups", () => {
  it("deleting a group leaves no thread assigned to it", () => {
    const next = deleteThreadGroup(base, "g1");
    expect(next.map((g) => g.id)).toEqual(["g2"]);
    expect(findThreadGroupId(next, "t1")).toBeNull();
  });

  it("removes a thread from whichever group holds it", () => {
    expect(findThreadGroupId(removeThreadFromGroups(base, "t3"), "t3")).toBeNull();
  });
});
