// @effect-diagnostics nodeBuiltinImport:off globalDate:off
import * as NodeFS from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { CommanderError } from "@sparky/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { COMMANDER_GROUPS_FILE_NAME, createCommanderGroupStore } from "./commanderGroupStore.ts";

describe("commanderGroupStore", () => {
  let root: string;

  const makeStore = () => createCommanderGroupStore({ rootDir: NodePath.join(root, "commanders") });

  const expectCommanderError = async (promise: Promise<unknown>, reason: string) => {
    const error = await promise.then(
      () => undefined,
      (cause: unknown) => cause,
    );
    expect(error).toBeInstanceOf(CommanderError);
    expect((error as CommanderError).reason).toBe(reason);
  };

  beforeEach(async () => {
    root = await NodeFS.mkdtemp(NodePath.join(NodeOS.tmpdir(), "commander-group-store-"));
  });

  afterEach(async () => {
    await NodeFS.rm(root, { recursive: true, force: true });
  });

  it("lists nothing before any group is created", async () => {
    expect(await makeStore().list()).toEqual([]);
  });

  it("creates a group with a trimmed name and de-duplicated members, and persists it", async () => {
    const store = makeStore();
    const created = await store.create({
      name: "  Ops team  ",
      commanderIds: ["thread-a", "thread-b", "thread-a"],
    });

    expect(created.name).toBe("Ops team");
    expect(created.commanderIds).toEqual(["thread-a", "thread-b"]);
    expect(created.id).toEqual(expect.any(String));

    // A fresh store over the same folder reads the same group back.
    expect(await makeStore().list()).toEqual([created]);
  });

  it("lets one commander belong to several groups", async () => {
    const store = makeStore();
    await store.create({ name: "One", commanderIds: ["thread-a"] });
    await store.create({ name: "Two", commanderIds: ["thread-a", "thread-b"] });

    const groups = await store.list();
    expect(groups.map((group) => group.commanderIds)).toEqual([
      ["thread-a"],
      ["thread-a", "thread-b"],
    ]);
  });

  it("allows an empty member list on create", async () => {
    const created = await makeStore().create({ name: "Empty", commanderIds: [] });
    expect(created.commanderIds).toEqual([]);
  });

  it("rejects a blank or too-long name", async () => {
    const store = makeStore();
    await expectCommanderError(store.create({ name: "   ", commanderIds: [] }), "invalid-input");
    await expectCommanderError(
      store.create({ name: "x".repeat(61), commanderIds: [] }),
      "invalid-input",
    );
    expect(await store.list()).toEqual([]);
  });

  it("rejects a malformed commander id and writes nothing", async () => {
    const store = makeStore();
    await expectCommanderError(
      store.create({ name: "Bad", commanderIds: ["../escape"] }),
      "invalid-input",
    );
    expect(await store.list()).toEqual([]);
  });

  it("renames a group and reports not-found for an unknown group", async () => {
    const store = makeStore();
    const created = await store.create({ name: "Old", commanderIds: [] });

    const renamed = await store.rename(created.id, " New ");
    expect(renamed.name).toBe("New");
    expect((await store.list())[0]?.name).toBe("New");

    await expectCommanderError(store.rename("missing", "Name"), "not-found");
  });

  it("adds members without duplicating existing ones", async () => {
    const store = makeStore();
    const created = await store.create({ name: "Team", commanderIds: ["thread-a"] });

    const updated = await store.addMembers(created.id, ["thread-a", "thread-b"]);
    expect(updated.commanderIds).toEqual(["thread-a", "thread-b"]);
  });

  it("removes members and ignores ids that are not in the group", async () => {
    const store = makeStore();
    const created = await store.create({ name: "Team", commanderIds: ["thread-a", "thread-b"] });

    const updated = await store.removeMembers(created.id, ["thread-a", "thread-z"]);
    expect(updated.commanderIds).toEqual(["thread-b"]);
  });

  it("reports not-found when changing members of an unknown group", async () => {
    const store = makeStore();
    await expectCommanderError(store.addMembers("missing", ["thread-a"]), "not-found");
    await expectCommanderError(store.removeMembers("missing", ["thread-a"]), "not-found");
  });

  it("deletes a group once; a second delete reports false instead of failing", async () => {
    const store = makeStore();
    const created = await store.create({ name: "Gone", commanderIds: [] });

    expect(await store.remove(created.id)).toBe(true);
    expect(await store.remove(created.id)).toBe(false);
    expect(await store.list()).toEqual([]);
  });

  it("removes a deleted commander from every group and counts the groups it changed", async () => {
    const store = makeStore();
    await store.create({ name: "One", commanderIds: ["thread-a", "thread-b"] });
    await store.create({ name: "Two", commanderIds: ["thread-b"] });
    await store.create({ name: "Three", commanderIds: ["thread-a"] });

    expect(await store.removeCommanderFromAllGroups("thread-a")).toBe(2);
    expect((await store.list()).map((group) => group.commanderIds)).toEqual([
      ["thread-b"],
      ["thread-b"],
      [],
    ]);
    expect(await store.removeCommanderFromAllGroups("thread-a")).toBe(0);
  });

  it("does not lose updates when creates run at the same time", async () => {
    const store = makeStore();
    await Promise.all(
      Array.from({ length: 5 }, (_, index) =>
        store.create({ name: `Group ${index}`, commanderIds: [`thread-${index}`] }),
      ),
    );
    expect(await store.list()).toHaveLength(5);
  });

  it("refuses to overwrite a corrupt file, so existing groups are not lost", async () => {
    const path = NodePath.join(root, "commanders", COMMANDER_GROUPS_FILE_NAME);
    await NodeFS.mkdir(NodePath.dirname(path), { recursive: true });
    await NodeFS.writeFile(path, "{ not json", "utf8");

    const store = makeStore();
    await expectCommanderError(store.list(), "storage");
    await expectCommanderError(store.create({ name: "New", commanderIds: [] }), "storage");
    expect(await NodeFS.readFile(path, "utf8")).toBe("{ not json");
  });
});
