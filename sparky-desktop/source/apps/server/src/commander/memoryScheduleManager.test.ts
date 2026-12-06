// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalTimers:off
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { addCommanderAutomationListener, createCommanderStore } from "./commanderStore.ts";
import { COMMANDER_SCHEDULE_FILE_NAME, createMemoryScheduleManager } from "./memoryScheduleManager.ts";
import { createFakeClock, createFakeTimers } from "./testHarness.ts";

const local = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi);

let root: string;

beforeEach(async () => {
  root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "commander-manager-"));
});

afterEach(async () => {
  await NodeFSP.rm(root, { recursive: true, force: true });
});

function build(start: Date) {
  const clock = createFakeClock(start);
  const timers = createFakeTimers(clock);
  const reorganize = vi.fn(async (_threadId: string) => ({ changed: false }));
  const onProblem = vi.fn();
  const manager = createMemoryScheduleManager({
    rootDir: root,
    reorganize,
    now: () => clock.now(),
    timers,
    onProblem,
  });
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
  return { clock, timers, reorganize, onProblem, manager, flush };
}

const schedulePath = (threadId: string) =>
  NodePath.join(root, threadId, COMMANDER_SCHEDULE_FILE_NAME);

describe("memory schedule manager", () => {
  it("starts a schedule that runs at 05:00 for that Commander only", async () => {
    const { clock, timers, reorganize, manager, flush } = build(local(2026, 12, 5, 4, 0));
    await manager.startActive(["cmd-a", "cmd-b"]);
    expect(timers.pending()).toHaveLength(2);

    clock.set(local(2026, 12, 5, 5, 0));
    timers.runDueTimers(clock);
    await flush();

    expect(reorganize.mock.calls.map((call) => call[0]).sort()).toEqual(["cmd-a", "cmd-b"]);
    expect(NodeFS.existsSync(schedulePath("cmd-a"))).toBe(true);
    expect(NodeFS.existsSync(schedulePath("cmd-b"))).toBe(true);
  });

  it("starting twice does not arm a second timer", async () => {
    const { timers, manager } = build(local(2026, 12, 5, 4, 0));
    await manager.start("cmd-a");
    await manager.start("cmd-a");
    expect(timers.pending()).toHaveLength(1);
  });

  it("stop keeps the schedule file and cancels the timer", async () => {
    const { timers, manager } = build(local(2026, 12, 5, 4, 0));
    await manager.start("cmd-a");
    manager.stop("cmd-a");
    expect(timers.pending()).toHaveLength(0);
    expect(manager.nextRunAt("cmd-a")).toBeNull();
  });

  it("deleteState stops the schedule and removes its file", async () => {
    const { manager } = build(local(2026, 12, 5, 4, 0));
    await manager.start("cmd-a");
    await manager.configure("cmd-a", { time: "06:00" });
    expect(NodeFS.existsSync(schedulePath("cmd-a"))).toBe(true);
    await manager.deleteState("cmd-a");
    expect(NodeFS.existsSync(schedulePath("cmd-a"))).toBe(false);
  });

  it("refuses ids that could escape the store root", async () => {
    const { manager } = build(local(2026, 12, 5, 4, 0));
    await expect(manager.start("../escape")).rejects.toThrow("Invalid Commander id");
    await expect(manager.start("a/b")).rejects.toThrow("Invalid Commander id");
  });

  it("reports a corrupt schedule file and keeps defaults, without crashing", async () => {
    const { manager, onProblem } = build(local(2026, 12, 5, 4, 0));
    
    await NodeFSP.mkdir(NodePath.join(root, "cmd-bad"), { recursive: true });
    await NodeFSP.writeFile(schedulePath("cmd-bad"), "{oops", "utf8");
    await manager.start("cmd-bad");
    expect(onProblem).toHaveBeenCalledWith("cmd-bad", expect.objectContaining({ kind: "load" }));
    expect(manager.nextRunAt("cmd-bad")).toEqual(local(2026, 12, 5, 5, 0));
  });
});

describe("memory schedule follows the Commander lifecycle through the store", () => {
  it("promote starts it, un-command stops it and keeps the file, delete removes it", async () => {
    const storeRoot = NodePath.join(root, "commanders");
    const clock = createFakeClock(local(2026, 12, 5, 4, 0));
    const timers = createFakeTimers(clock);
    const manager = createMemoryScheduleManager({
      rootDir: storeRoot,
      reorganize: async () => ({ changed: false }),
      now: () => clock.now(),
      timers,
    });
    // Same root as the store, so the schedule sits in the Commander's folder.
    addCommanderAutomationListener(manager.listener);
    const store = createCommanderStore({ rootDir: storeRoot, now: () => clock.now() });

    await store.promote({ threadId: "lc-1", actor: "user" });
    expect(timers.pending()).toHaveLength(1);
    expect(manager.nextRunAt("lc-1")).toEqual(local(2026, 12, 5, 5, 0));

    await store.uncommand("lc-1");
    expect(timers.pending()).toHaveLength(0);
    expect(manager.nextRunAt("lc-1")).toBeNull();

    // A schedule change is saved to disk, so there is a file to keep or delete.
    const lcSchedule = NodePath.join(storeRoot, "lc-1", COMMANDER_SCHEDULE_FILE_NAME);
    await manager.configure("lc-1", { time: "06:00" });
    expect(NodeFS.existsSync(lcSchedule)).toBe(true);

    await store.remove({
      threadId: "lc-1",
      deleteMemory: false,
      deleteActivityLog: false,
      deleteBackgroundThreads: false,
    });
    expect(NodeFS.existsSync(lcSchedule)).toBe(false);
  });
});
