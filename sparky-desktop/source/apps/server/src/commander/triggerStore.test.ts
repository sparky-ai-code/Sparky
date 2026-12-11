// @effect-diagnostics nodeBuiltinImport:off
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import {
  MAX_TRIGGER_GOAL_CHARS,
  TRIGGER_STORE_FILE_NAME,
  createTriggerStore,
} from "./triggerStore.ts";

let dir: string;

beforeEach(async () => {
  dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "commander-store-"));
});

afterEach(async () => {
  await NodeFSP.rm(dir, { recursive: true, force: true });
});

describe("createTriggerStore", () => {
  it("creates, updates, and removes a trigger for its Commander only", async () => {
    const store = createTriggerStore({ rootDir: dir });
    const created = await store.create({
      commanderId: "a",
      name: "  News  ",
      goal: "top three headlines",
      threadId: null,
    });
    expect(created).toMatchObject({ name: "News", displayMode: "failures", enabled: true });

    await expect(store.update("b", created.id, { enabled: false })).rejects.toThrow();
    const updated = await store.update("a", created.id, { displayMode: "all" });
    expect(updated.displayMode).toBe("all");

    expect(await store.remove("b", created.id)).toBe(false);
    expect(await store.remove("a", created.id)).toBe(true);
    expect(await store.listAll()).toEqual([]);
  });

  it("rejects empty or oversized text", async () => {
    const store = createTriggerStore({ rootDir: dir });
    await expect(
      store.create({ commanderId: "a", name: "  ", goal: "x", threadId: null }),
    ).rejects.toThrow();
    await expect(
      store.create({
        commanderId: "a",
        name: "ok",
        goal: "x".repeat(MAX_TRIGGER_GOAL_CHARS + 1),
        threadId: null,
      }),
    ).rejects.toThrow();
  });

  it("moves a corrupt file aside instead of overwriting it", async () => {
    const file = NodePath.join(dir, TRIGGER_STORE_FILE_NAME);
    await NodeFSP.writeFile(file, "{not json", "utf8");
    const store = createTriggerStore({
      rootDir: dir,
      now: () => "2026-12-05T10:00:00.000Z",
    });
    expect(await store.listAll()).toEqual([]);
    const files = await NodeFSP.readdir(dir);
    expect(files.some((name) => name.startsWith(`${TRIGGER_STORE_FILE_NAME}.corrupt-`))).toBe(true);
  });

  it("disables triggers on un-command and purges everything on delete", async () => {
    const store = createTriggerStore({ rootDir: dir });
    await store.create({ commanderId: "a", name: "t1", goal: "g", threadId: null });
    await store.create({ commanderId: "b", name: "t2", goal: "g", threadId: null });
    await store.registerBackgroundThread("bg-a", "a");

    expect(await store.disableAllFor("a")).toBe(1);
    const all = await store.listAll();
    expect(all.find((t) => t.commanderId === "a")?.enabled).toBe(false);
    expect(all.find((t) => t.commanderId === "b")?.enabled).toBe(true);

    expect(await store.removeAllFor("a")).toBe(1);
    expect(await store.backgroundOwner("bg-a")).toBeNull();
    expect((await store.listAll()).map((t) => t.commanderId)).toEqual(["b"]);
  });

  it("moves triggers and background threads to another Commander on re-command", async () => {
    const store = createTriggerStore({ rootDir: dir });
    await store.create({ commanderId: "a", name: "t1", goal: "g", threadId: null });
    await store.create({ commanderId: "b", name: "t2", goal: "g", threadId: null });
    await store.registerBackgroundThread("bg-a", "a");
    await store.registerBackgroundThread("bg-b", "b");

    await store.moveCommander("a", "new");

    const all = await store.listAll();
    expect(all.filter((t) => t.commanderId === "new").map((t) => t.name)).toEqual(["t1"]);
    expect(all.filter((t) => t.commanderId === "a")).toEqual([]);
    expect(all.find((t) => t.commanderId === "b")?.name).toBe("t2");
    expect(await store.backgroundOwner("bg-a")).toBe("new");
    expect(await store.backgroundOwner("bg-b")).toBe("b");
  });
});
