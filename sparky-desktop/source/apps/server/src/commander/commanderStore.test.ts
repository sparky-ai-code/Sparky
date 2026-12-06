// @effect-diagnostics nodeBuiltinImport:off globalDate:off
import * as NodeFS from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { CommanderError } from "@sparky/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
  COMMANDER_MEMORY_FILE_NAME,
  createCommanderStore,
  registerCommanderLifecycleHooks,
} from "./commanderStore.ts";

const PNG_DATA_URL = `data:image/png;base64,${Buffer.from("png-bytes").toString("base64")}`;

describe("commanderStore", () => {
  let root: string;
  let stopAutomation = vi.fn<(threadId: string) => void>();
  let deleteBackgroundThread = vi.fn<(threadId: string) => Promise<boolean>>();

  const makeStore = () =>
    createCommanderStore({
      rootDir: NodePath.join(root, "commanders"),
      hooks: {
        stopAutomation: (threadId) => stopAutomation(threadId),
        deleteBackgroundThread: (threadId) => deleteBackgroundThread(threadId),
      },
    });

  beforeEach(async () => {
    root = await NodeFS.mkdtemp(NodePath.join(NodeOS.tmpdir(), "commander-store-"));
    stopAutomation = vi.fn<(threadId: string) => void>();
    deleteBackgroundThread = vi.fn<(threadId: string) => Promise<boolean>>(async () => true);
  });

  afterEach(async () => {
    await NodeFS.rm(root, { recursive: true, force: true });
  });

  describe("promotion and identity", () => {
    it("promotes a thread, creates its folder and a memory template, and lists it", async () => {
      const store = makeStore();
      const record = await store.promote({
        threadId: "thread-1",
        actor: "user",
        icon: { kind: "lucide", name: "rocket" },
      });

      expect(record).toMatchObject({
        threadId: "thread-1",
        active: true,
        promotedBy: "user",
        icon: { kind: "lucide", name: "rocket" },
      });
      const memory = await store.readMemory("thread-1");
      expect(memory.status).toBe("ok");
      expect(memory.content).toContain("## Liked");
      expect(memory.content).toContain("## Disliked");
      expect(memory.content).toContain("## Rejected");
      const listed = await store.list();
      expect(listed.map((commander) => commander.threadId)).toEqual(["thread-1"]);
    });

    it("refuses a Commander promoting a thread the user started, without asking", async () => {
      const store = makeStore();
      const error = await store
        .promote({ threadId: "user-thread", actor: "commander", threadOrigin: "user" })
        .catch((cause: unknown) => cause);
      expect(error).toBeInstanceOf(CommanderError);
      expect((error as CommanderError).reason).toBe("approval-required");
      expect(await store.list()).toEqual([]);
    });

    it("lets a Commander promote a thread it created", async () => {
      const store = makeStore();
      const record = await store.promote({
        threadId: "child-thread",
        actor: "commander",
        threadOrigin: "commander",
      });
      expect(record.promotedBy).toBe("commander");
    });

    it("stores an uploaded image icon and returns it as a data URL", async () => {
      const store = makeStore();
      await store.promote({ threadId: "thread-img", actor: "user" });
      const record = await store.setIcon("thread-img", { kind: "image", dataUrl: PNG_DATA_URL });
      expect(record.icon).toEqual({ kind: "image", dataUrl: PNG_DATA_URL });
      const again = await makeStore().get("thread-img");
      expect(again?.icon).toEqual({ kind: "image", dataUrl: PNG_DATA_URL });
    });

    it("rejects an unknown lucide icon, a non-image upload, and an oversize upload", async () => {
      const store = makeStore();
      await store.promote({ threadId: "thread-x", actor: "user" });
      await expect(
        store.setIcon("thread-x", { kind: "lucide", name: "not-an-icon" as never }),
      ).rejects.toMatchObject({ reason: "invalid-input" });
      await expect(
        store.setIcon("thread-x", {
          kind: "image",
          dataUrl: `data:text/html;base64,${Buffer.from("<b>").toString("base64")}`,
        }),
      ).rejects.toMatchObject({ reason: "invalid-input" });
      const huge = Buffer.alloc(300 * 1024, 1).toString("base64");
      await expect(
        store.setIcon("thread-x", { kind: "image", dataUrl: `data:image/png;base64,${huge}` }),
      ).rejects.toMatchObject({ reason: "invalid-input" });
    });

    it("rejects thread ids that could escape the commanders folder", async () => {
      const store = makeStore();
      await expect(
        store.promote({ threadId: "../escape", actor: "user" }),
      ).rejects.toMatchObject({ reason: "invalid-input" });
    });
  });

  describe("un-command", () => {
    it("stops automation, hides the Commander, and keeps memory and activity log readable", async () => {
      const store = makeStore();
      await store.promote({ threadId: "t1", actor: "user" });
      await store.recordPreference({ threadId: "t1", sentiment: "liked", text: "short answers" });
      await store.appendActivity("t1", {
        kind: "background-thread",
        request: "check build",
        silentRetries: 0,
        escalated: false,
      });

      const record = await store.uncommand("t1");

      expect(record.active).toBe(false);
      expect(stopAutomation).toHaveBeenCalledWith("t1");
      expect(await store.list()).toEqual([]);
      expect((await store.get("t1"))?.active).toBe(false);
      expect((await store.readMemory("t1")).content).toContain("- short answers");
      expect(await store.listActivity("t1")).toHaveLength(1);
    });
  });

  describe("delete with separate choices", () => {
    it("removes the Commander but keeps memory and log when the user chose not to delete them", async () => {
      const store = makeStore();
      await store.promote({ threadId: "t2", actor: "user" });
      await store.appendActivity("t2", {
        kind: "background-thread",
        request: "r",
        silentRetries: 1,
        escalated: false,
      });

      const result = await store.remove({
        threadId: "t2",
        deleteMemory: false,
        deleteActivityLog: false,
        deleteBackgroundThreads: false,
      });

      expect(result).toMatchObject({
        deleted: true,
        memoryDeleted: false,
        activityLogDeleted: false,
        backgroundThreadsDeleted: [],
      });
      expect(deleteBackgroundThread).not.toHaveBeenCalled();
      expect((await store.readMemory("t2")).status).toBe("ok");
      expect(await store.list()).toEqual([]);
    });

    it("deletes memory and log only when each is chosen, and removes the folder once empty", async () => {
      const store = makeStore();
      await store.promote({ threadId: "t3", actor: "user" });
      await store.appendActivity("t3", {
        kind: "action",
        request: "change theme",
        silentRetries: 0,
        escalated: false,
      });

      const result = await store.remove({
        threadId: "t3",
        deleteMemory: true,
        deleteActivityLog: true,
        deleteBackgroundThreads: false,
      });

      expect(result.memoryDeleted).toBe(true);
      expect(result.activityLogDeleted).toBe(true);
      expect((await store.readMemory("t3")).status).toBe("missing");
      await expect(NodeFS.stat(NodePath.join(root, "commanders", "t3"))).rejects.toThrow();
    });

    it("deletes background threads from the log only when confirmed, and reports failures", async () => {
      const store = makeStore();
      await store.promote({ threadId: "t4", actor: "user" });
      await store.appendActivity("t4", {
        kind: "background-thread",
        request: "a",
        backgroundThreadId: "bg-1",
        silentRetries: 0,
        escalated: false,
      });
      await store.appendActivity("t4", {
        kind: "background-thread",
        request: "b",
        backgroundThreadId: "bg-2",
        silentRetries: 0,
        escalated: false,
      });
      deleteBackgroundThread.mockImplementation(async (id: string) => id === "bg-1");

      const result = await store.remove({
        threadId: "t4",
        deleteMemory: false,
        deleteActivityLog: false,
        deleteBackgroundThreads: true,
      });

      expect(result.backgroundThreadsDeleted).toEqual(["bg-1"]);
      expect(result.backgroundThreadsFailed).toEqual(["bg-2"]);
      expect(stopAutomation).toHaveBeenCalledWith("t4");
    });

    it("leaves background threads alone when the user did not confirm", async () => {
      const store = makeStore();
      await store.promote({ threadId: "t5", actor: "user" });
      await store.appendActivity("t5", {
        kind: "background-thread",
        request: "a",
        backgroundThreadId: "bg-9",
        silentRetries: 0,
        escalated: false,
      });
      await store.remove({
        threadId: "t5",
        deleteMemory: false,
        deleteActivityLog: false,
        deleteBackgroundThreads: false,
      });
      expect(deleteBackgroundThread).not.toHaveBeenCalled();
    });
  });

  describe("memory file", () => {
    it("moves an item between Liked and Disliked and never keeps both", async () => {
      const store = makeStore();
      await store.promote({ threadId: "m1", actor: "user" });
      await store.recordPreference({ threadId: "m1", sentiment: "disliked", text: "long intros" });
      await store.recordPreference({ threadId: "m1", sentiment: "liked", text: "Long intros" });

      const content = (await store.readMemory("m1")).content;
      const liked = content.split("## Disliked")[0]!;
      const disliked = content.split("## Disliked")[1]!.split("## Rejected")[0]!;
      expect(liked).toContain("- Long intros");
      expect(disliked).not.toContain("long intros");
    });

    it("does not duplicate a preference that is already recorded", async () => {
      const store = makeStore();
      await store.promote({ threadId: "m2", actor: "user" });
      await store.recordPreference({ threadId: "m2", sentiment: "liked", text: "emoji" });
      await store.recordPreference({ threadId: "m2", sentiment: "liked", text: "emoji" });
      const occurrences = (await store.readMemory("m2")).content.split("- emoji").length - 1;
      expect(occurrences).toBe(1);
    });

    it("reorganizes duplicates while keeping text it does not recognise", async () => {
      const store = makeStore();
      await store.promote({ threadId: "m3", actor: "user" });
      const folder = NodePath.join(root, "commanders", "m3");
      await NodeFS.writeFile(
        NodePath.join(folder, COMMANDER_MEMORY_FILE_NAME),
        [
          "Notes I wrote by hand.",
          "",
          "## Liked",
          "- tea",
          "- tea",
          "",
          "## Hobbies",
          "- chess",
          "",
        ].join("\n"),
      );

      const result = await store.reorganizeMemory("m3");
      const content = (await store.readMemory("m3")).content;

      expect(result.changed).toBe(true);
      expect(content.split("- tea").length - 1).toBe(1);
      expect(content).toContain("Notes I wrote by hand.");
      expect(content).toContain("## Hobbies");
      expect(content).toContain("- chess");
    });

    it("reports an oversize memory file as unreadable and backs it up before overwriting", async () => {
      const store = makeStore();
      await store.promote({ threadId: "m4", actor: "user" });
      const folder = NodePath.join(root, "commanders", "m4");
      const path = NodePath.join(folder, COMMANDER_MEMORY_FILE_NAME);
      await NodeFS.writeFile(path, "x".repeat(1024 * 1024 + 10));

      expect((await store.readMemory("m4")).status).toBe("unreadable");
      await store.writeMemory("m4", "## Liked\n- fresh\n");

      const files = await NodeFS.readdir(folder);
      expect(files.some((name) => name.startsWith(`${COMMANDER_MEMORY_FILE_NAME}.backup-`))).toBe(
        true,
      );
      expect((await store.readMemory("m4")).content).toBe("## Liked\n- fresh\n");
    });

    it("returns an empty turn memory when the file is missing", async () => {
      expect(await makeStore().memoryForTurn("nobody")).toBe("");
    });
  });

  describe("activity log", () => {
    it("returns the newest entries first, capped by limit, and skips a damaged line", async () => {
      const store = makeStore();
      await store.promote({ threadId: "a1", actor: "user" });
      for (const request of ["first", "second", "third"]) {
        await store.appendActivity("a1", {
          kind: "background-thread",
          request,
          silentRetries: 0,
          escalated: false,
        });
      }
      const logPath = NodePath.join(root, "commanders", "a1", "activity.jsonl");
      await NodeFS.appendFile(logPath, "{not json\n");

      const entries = await store.listActivity("a1", 2);
      expect(entries.map((entry) => entry.request)).toEqual(["third", "second"]);
    });

    it("returns an empty list for a Commander with no activity yet", async () => {
      expect(await makeStore().listActivity("none")).toEqual([]);
    });
  });

  it("calls the lifecycle hooks registered at startup", async () => {
    const stop = vi.fn();
    registerCommanderLifecycleHooks({ stopAutomation: stop });
    const store = createCommanderStore({ rootDir: NodePath.join(root, "commanders") });
    await store.promote({ threadId: "reg", actor: "user" });
    await store.uncommand("reg");
    expect(stop).toHaveBeenCalledWith("reg");
    registerCommanderLifecycleHooks({ stopAutomation: () => undefined });
  });
});
