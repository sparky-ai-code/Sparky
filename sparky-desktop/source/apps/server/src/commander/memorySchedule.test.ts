// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalTimers:off
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import {
  DEFAULT_MEMORY_SCHEDULE_STATE,
  MEMORY_RUN_RETRY_DELAY_MS,
  createJsonMemoryScheduleStore,
  createMemoryScheduler,
  nextMemoryRunAt,
  parseMemoryScheduleState,
  validateMemoryScheduleConfig,
  type MemoryScheduleConfig,
} from "./memorySchedule.ts";
import { createFakeClock, createFakeScheduleStore, createFakeTimers } from "./testHarness.ts";

const DAILY: MemoryScheduleConfig = { time: "05:00", intervalDays: 1, enabled: true };
/** Local-time helper so the tests hold in any timezone. */
const local = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi);

describe("nextMemoryRunAt", () => {
  it("defaults to 05:00 local time", () => {
    expect(validateMemoryScheduleConfig({})).toEqual({
      ok: true,
      config: { time: "05:00", intervalDays: 1, enabled: true },
    });
  });

  it("first run is the next 05:00 after now, later the same day if still ahead", () => {
    expect(nextMemoryRunAt(local(2026, 12, 5, 4, 0), DAILY, null)).toEqual(
      local(2026, 12, 5, 5, 0),
    );
  });

  it("first run is tomorrow 05:00 when today's has passed", () => {
    expect(nextMemoryRunAt(local(2026, 12, 5, 9, 0), DAILY, null)).toEqual(
      local(2026, 12, 6, 5, 0),
    );
  });

  it("the run after a completed run is the next day at the set time", () => {
    expect(nextMemoryRunAt(local(2026, 12, 5, 5, 2), DAILY, local(2026, 12, 5, 5, 0))).toEqual(
      local(2026, 12, 6, 5, 0),
    );
  });

  it("is due now when the app was closed past the scheduled time", () => {
    const now = local(2026, 12, 7, 9, 0);
    expect(nextMemoryRunAt(now, DAILY, local(2026, 12, 5, 5, 0))).toEqual(now);
  });

  it("honours a custom interval and time", () => {
    const config = { time: "06:30", intervalDays: 3, enabled: true };
    expect(nextMemoryRunAt(local(2026, 12, 6, 0, 0), config, local(2026, 12, 5, 6, 30))).toEqual(
      local(2026, 12, 8, 6, 30),
    );
  });

  it("is null when disabled", () => {
    expect(
      nextMemoryRunAt(local(2026, 12, 5, 0, 0), { ...DAILY, enabled: false }, null),
    ).toBeNull();
  });
});

describe("validateMemoryScheduleConfig", () => {
  it.each([
    { time: "5:00" },
    { time: "24:00" },
    { time: "12:60" },
    { intervalDays: 0 },
    { intervalDays: 1.5 },
    { intervalDays: 400 },
    { enabled: "yes" },
  ])("rejects %o", (input) => {
    expect(validateMemoryScheduleConfig(input).ok).toBe(false);
  });
});

describe("parseMemoryScheduleState", () => {
  it("treats a non-object file as defaults with a problem", () => {
    const result = parseMemoryScheduleState("nope");
    expect(result.state).toEqual(DEFAULT_MEMORY_SCHEDULE_STATE);
    expect(result.problem).toBeTruthy();
  });

  it("keeps a valid stored state", () => {
    const stored = {
      time: "07:15",
      intervalDays: 2,
      enabled: true,
      lastRunAt: "2026-12-05T05:00:00.000Z",
    };
    expect(parseMemoryScheduleState(stored)).toEqual({
      state: { ...stored, lastRunAt: "2026-12-05T05:00:00.000Z" },
    });
  });

  it("drops an unreadable last run time and reports it", () => {
    const result = parseMemoryScheduleState({
      ...DEFAULT_MEMORY_SCHEDULE_STATE,
      lastRunAt: "garbage",
    });
    expect(result.state.lastRunAt).toBeNull();
    expect(result.problem).toBeTruthy();
  });
});

describe("memory scheduler", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function build(opts: {
    start: Date;
    store?: ReturnType<typeof createFakeScheduleStore>;
    reorganize?: () => Promise<void>;
    onProblem?: (p: unknown) => void;
  }) {
    const clock = createFakeClock(opts.start);
    const timers = createFakeTimers(clock);
    const store = opts.store ?? createFakeScheduleStore();
    const reorganize = vi.fn(opts.reorganize ?? (async () => {}));
    const onProblem = vi.fn(opts.onProblem ?? (() => {}));
    const scheduler = createMemoryScheduler({
      store,
      now: () => clock.now(),
      timers,
      reorganize,
      onProblem,
    });
    return { clock, timers, store, reorganize, onProblem, scheduler };
  }

  /** Let pending promise callbacks run. */
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("runs once at 05:00 and records the run time", async () => {
    const { clock, timers, store, reorganize, scheduler } = build({
      start: local(2026, 12, 5, 4, 0),
    });
    await scheduler.start();
    expect(scheduler.nextRunAt()).toEqual(local(2026, 12, 5, 5, 0));

    clock.set(local(2026, 12, 5, 5, 0));
    timers.runDueTimers(clock);
    await flush();

    expect(reorganize).toHaveBeenCalledTimes(1);
    expect(store.saves.at(-1)?.lastRunAt).toBe(local(2026, 12, 5, 5, 0).toISOString());
    expect(scheduler.nextRunAt()).toEqual(local(2026, 12, 6, 5, 0));
  });

  it("does not run again after a restart before the next 05:00", async () => {
    const first = build({ start: local(2026, 12, 5, 4, 0) });
    await first.scheduler.start();
    first.clock.set(local(2026, 12, 5, 5, 0));
    first.timers.runDueTimers(first.clock);
    await flush();
    first.scheduler.stop();

    const restarted = build({
      start: local(2026, 12, 5, 20, 0),
      store: first.store,
    });
    await restarted.scheduler.start();
    expect(restarted.reorganize).not.toHaveBeenCalled();
    expect(restarted.scheduler.nextRunAt()).toEqual(local(2026, 12, 6, 5, 0));
  });

  it("catches up once at start when the app was closed past a due run", async () => {
    const store = createFakeScheduleStore({
      time: "05:00",
      intervalDays: 1,
      enabled: true,
      lastRunAt: local(2026, 12, 3, 5, 0).toISOString(),
    });
    const { reorganize, scheduler } = build({ start: local(2026, 12, 5, 9, 0), store });
    await scheduler.start();
    await flush();
    expect(reorganize).toHaveBeenCalledTimes(1);
  });

  it("honours a changed time and interval", async () => {
    const { clock, scheduler, store } = build({ start: local(2026, 12, 5, 4, 0) });
    await scheduler.start();
    const result = await scheduler.configure({ time: "06:30", intervalDays: 2 });
    expect(result.ok).toBe(true);
    expect(store.saves.at(-1)).toMatchObject({ time: "06:30", intervalDays: 2 });
    expect(scheduler.nextRunAt()).toEqual(local(2026, 12, 5, 6, 30));
    expect(clock.now()).toEqual(local(2026, 12, 5, 4, 0));
  });

  it("refuses an invalid configuration and keeps the current one", async () => {
    const { store, scheduler } = build({ start: local(2026, 12, 5, 4, 0) });
    await scheduler.start();
    const before = store.saves.length;
    const result = await scheduler.configure({ time: "99:99" });
    expect(result.ok).toBe(false);
    expect(store.saves.length).toBe(before);
    expect(scheduler.getState().time).toBe("05:00");
  });

  it("disabling stops scheduled runs", async () => {
    const { scheduler } = build({ start: local(2026, 12, 5, 4, 0) });
    await scheduler.start();
    await scheduler.configure({ enabled: false });
    expect(scheduler.nextRunAt()).toBeNull();
  });

  it("stop clears the timer and nothing runs afterwards", async () => {
    const { clock, timers, reorganize, scheduler } = build({ start: local(2026, 12, 5, 4, 0) });
    await scheduler.start();
    scheduler.stop();
    expect(timers.pending()).toHaveLength(0);
    clock.set(local(2026, 12, 5, 6, 0));
    timers.runDueTimers(clock);
    await flush();
    expect(reorganize).not.toHaveBeenCalled();
  });

  it("a failed run reports the problem, keeps the last run time, and retries later", async () => {
    let calls = 0;
    const { clock, timers, store, onProblem, reorganize, scheduler } = build({
      start: local(2026, 12, 5, 4, 0),
      reorganize: async () => {
        calls += 1;
        if (calls === 1) throw new Error("memory file is locked");
      },
    });
    await scheduler.start();
    clock.set(local(2026, 12, 5, 5, 0));
    timers.runDueTimers(clock);
    await flush();

    expect(onProblem).toHaveBeenCalledWith({
      kind: "run-failed",
      message: "memory file is locked",
    });
    expect(store.saves).toHaveLength(0);

    clock.advance(MEMORY_RUN_RETRY_DELAY_MS);
    timers.runDueTimers(clock);
    await flush();
    expect(reorganize).toHaveBeenCalledTimes(2);
    expect(store.saves).toHaveLength(1);
  });

  it("surfaces a corrupt stored schedule instead of failing", async () => {
    // A stored non-object value is what a corrupt or hand-edited file produces after parsing.
    const store = createFakeScheduleStore("{not json");
    const { onProblem, scheduler } = build({ start: local(2026, 12, 5, 4, 0), store });
    await scheduler.start();
    expect(onProblem).toHaveBeenCalledWith({ kind: "load", message: expect.any(String) });
    expect(scheduler.getState()).toEqual(DEFAULT_MEMORY_SCHEDULE_STATE);
  });
});

describe("JSON file schedule store", () => {
  let dir: string | undefined;
  afterEach(async () => {
    if (dir) await NodeFSP.rm(dir, { recursive: true, force: true });
    dir = undefined;
  });

  it("returns defaults when no file exists, then round-trips a saved state", async () => {
    dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "commander-schedule-"));
    const path = NodePath.join(dir, "nested", "schedule.json");
    const store = createJsonMemoryScheduleStore(path);

    expect((await store.load()).state).toEqual(DEFAULT_MEMORY_SCHEDULE_STATE);

    const state = {
      ...DEFAULT_MEMORY_SCHEDULE_STATE,
      time: "08:00",
      lastRunAt: new Date(0).toISOString(),
    };
    await store.save(state);
    expect((await store.load()).state).toEqual(state);
    expect(JSON.parse(await NodeFSP.readFile(path, "utf8"))).toEqual(state);

    await store.remove();
    expect((await store.load()).state).toEqual(DEFAULT_MEMORY_SCHEDULE_STATE);
  });

  it("degrades to defaults with a problem for a corrupt file, without deleting it", async () => {
    dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "commander-schedule-"));
    const path = NodePath.join(dir, "schedule.json");
    await NodeFSP.writeFile(path, "{broken", "utf8");
    const result = await createJsonMemoryScheduleStore(path).load();
    expect(result.state).toEqual(DEFAULT_MEMORY_SCHEDULE_STATE);
    expect(result.problem).toBeTruthy();
    expect(await NodeFSP.readFile(path, "utf8")).toBe("{broken");
  });
});
