// @effect-diagnostics nodeBuiltinImport:off globalDate:off
/**
 * Daily memory reorganization schedule for one Commander (spec section 6).
 *
 * Default: 05:00 local time, every day. The user can change the time and the
 * interval. The last run time is persisted, so a restart does not restart the
 * count. If the app was closed when a run came due, one catch-up run happens
 * at the next start.
 *
 * Nothing here depends on the developer's machine: the storage path is supplied
 * by the caller from the app's own data directory, and the clock and timers are
 * injected.
 *
 * @module commander/memorySchedule
 */
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

export const DEFAULT_MEMORY_RUN_TIME = "05:00";
export const DEFAULT_MEMORY_INTERVAL_DAYS = 1;
export const MAX_MEMORY_INTERVAL_DAYS = 365;
/** How long to wait before retrying a run that failed. */
export const MEMORY_RUN_RETRY_DELAY_MS = 60 * 60 * 1000;
/** `setTimeout` cannot wait longer than this; longer waits re-arm on wake-up. */
const MAX_TIMER_DELAY_MS = 2 ** 31 - 1;

export interface MemoryScheduleConfig {
  /** Local time of day in 24-hour `HH:MM`. */
  readonly time: string;
  /** Run every N days, from 1 to MAX_MEMORY_INTERVAL_DAYS. */
  readonly intervalDays: number;
  readonly enabled: boolean;
}

export interface MemoryScheduleState extends MemoryScheduleConfig {
  /** ISO timestamp of the last successful run, or null if none. */
  readonly lastRunAt: string | null;
}

export const DEFAULT_MEMORY_SCHEDULE_STATE: MemoryScheduleState = {
  time: DEFAULT_MEMORY_RUN_TIME,
  intervalDays: DEFAULT_MEMORY_INTERVAL_DAYS,
  enabled: true,
  lastRunAt: null,
};

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function parseRunTime(
  time: string,
): { readonly hour: number; readonly minute: number } | null {
  const match = TIME_PATTERN.exec(time);
  if (!match) return null;
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

export type ConfigValidation =
  | { readonly ok: true; readonly config: MemoryScheduleConfig }
  | { readonly ok: false; readonly message: string };

/** Validate a proposed config. Never throws. */
export function validateMemoryScheduleConfig(input: {
  readonly time?: unknown;
  readonly intervalDays?: unknown;
  readonly enabled?: unknown;
}): ConfigValidation {
  const time = input.time ?? DEFAULT_MEMORY_RUN_TIME;
  if (typeof time !== "string" || parseRunTime(time) === null) {
    return { ok: false, message: "Expected a time of day like 05:00." };
  }
  const intervalDays = input.intervalDays ?? DEFAULT_MEMORY_INTERVAL_DAYS;
  if (
    typeof intervalDays !== "number" ||
    !Number.isInteger(intervalDays) ||
    intervalDays < 1 ||
    intervalDays > MAX_MEMORY_INTERVAL_DAYS
  ) {
    return {
      ok: false,
      message: `Expected a whole number of days from 1 to ${MAX_MEMORY_INTERVAL_DAYS}.`,
    };
  }
  const enabled = input.enabled ?? true;
  if (typeof enabled !== "boolean") {
    return { ok: false, message: "Expected true or false." };
  }
  return { ok: true, config: { time, intervalDays, enabled } };
}

/**
 * The next time a run is due, given the last successful run.
 *
 * - Disabled: null.
 * - No previous run: the next occurrence of the time, strictly after `now`.
 * - Previous run: the local date of that run plus the interval, at the time.
 *   If that moment has already passed (the app was closed), it is due now.
 */
export function nextMemoryRunAt(
  now: Date,
  config: MemoryScheduleConfig,
  lastRunAt: Date | null,
): Date | null {
  if (!config.enabled) return null;
  const at = parseRunTime(config.time);
  if (at === null) return null;

  if (lastRunAt === null) {
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), at.hour, at.minute);
    if (today.getTime() > now.getTime()) return today;
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, at.hour, at.minute);
  }

  const due = new Date(
    lastRunAt.getFullYear(),
    lastRunAt.getMonth(),
    lastRunAt.getDate() + config.intervalDays,
    at.hour,
    at.minute,
  );
  return due.getTime() <= now.getTime() ? now : due;
}

/**
 * Parse stored JSON into a state. Anything unreadable falls back to defaults.
 * Returns a problem message so the caller can surface it instead of failing silently.
 */
export function parseMemoryScheduleState(raw: unknown): {
  readonly state: MemoryScheduleState;
  readonly problem?: string;
} {
  if (typeof raw !== "object" || raw === null) {
    return { state: DEFAULT_MEMORY_SCHEDULE_STATE, problem: "Schedule file is not an object." };
  }
  const record = raw as Record<string, unknown>;
  const config = validateMemoryScheduleConfig(record);
  if (!config.ok) {
    return {
      state: DEFAULT_MEMORY_SCHEDULE_STATE,
      problem: `Schedule file is invalid: ${config.message}`,
    };
  }
  let lastRunAt: string | null = null;
  if (record.lastRunAt !== undefined && record.lastRunAt !== null) {
    if (typeof record.lastRunAt !== "string" || Number.isNaN(Date.parse(record.lastRunAt))) {
      return {
        state: { ...config.config, lastRunAt: null },
        problem: "Schedule file has an unreadable last run time; it will be treated as never run.",
      };
    }
    lastRunAt = new Date(record.lastRunAt).toISOString();
  }
  return { state: { ...config.config, lastRunAt } };
}

/** Storage port for the schedule. */
export interface MemoryScheduleStore {
  load(): Promise<{ readonly state: MemoryScheduleState; readonly problem?: string }>;
  save(state: MemoryScheduleState): Promise<void>;
  remove(): Promise<void>;
}

/**
 * JSON file store with an atomic write (temp file, then rename). A missing file
 * means defaults. A corrupt file falls back to defaults with a problem message;
 * it is not overwritten until the next successful save.
 */
export function createJsonMemoryScheduleStore(filePath: string): MemoryScheduleStore {
  return {
    async load() {
      let text: string;
      try {
        text = await NodeFSP.readFile(filePath, "utf8");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          return { state: DEFAULT_MEMORY_SCHEDULE_STATE };
        }
        return {
          state: DEFAULT_MEMORY_SCHEDULE_STATE,
          problem: `Could not read schedule file: ${(error as Error).message}`,
        };
      }
      try {
        return parseMemoryScheduleState(JSON.parse(text));
      } catch {
        return {
          state: DEFAULT_MEMORY_SCHEDULE_STATE,
          problem: "Schedule file is not valid JSON; using defaults.",
        };
      }
    },
    async save(state) {
      await NodeFSP.mkdir(NodePath.dirname(filePath), { recursive: true });
      const tempPath = `${filePath}.${process.pid}.tmp`;
      await NodeFSP.writeFile(tempPath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
      await NodeFSP.rename(tempPath, filePath);
    },
    async remove() {
      await NodeFSP.rm(filePath, { force: true });
    },
  };
}

export interface TimerPort {
  set(callback: () => void, delayMs: number): unknown;
  clear(handle: unknown): void;
}

export interface MemorySchedulerProblem {
  readonly kind: "load" | "run-failed";
  readonly message: string;
}

export interface MemorySchedulerDeps {
  readonly store: MemoryScheduleStore;
  readonly now: () => Date;
  readonly timers: TimerPort;
  /** Reorganizes this Commander's memory file. Bound to one Commander by the caller. */
  readonly reorganize: () => Promise<void>;
  readonly onProblem?: (problem: MemorySchedulerProblem) => void;
  readonly retryDelayMs?: number;
}

export type ScheduleUpdateResult =
  | { readonly ok: true; readonly state: MemoryScheduleState }
  | { readonly ok: false; readonly message: string };

export interface MemoryScheduler {
  /** Load the stored state and arm the timer. Runs a catch-up if a run is overdue. */
  start(): Promise<void>;
  /** Clear the timer and stop scheduling. The stored state is kept. */
  stop(): void;
  /** Change the time, interval, or enabled flag, then re-arm. */
  configure(patch: Partial<MemoryScheduleConfig>): Promise<ScheduleUpdateResult>;
  /** Run the reorganization now. Does not move the schedule unless the run succeeds. */
  runNow(): Promise<void>;
  /** The next scheduled run, or null when stopped or disabled. */
  nextRunAt(): Date | null;
  /** The current state, after load. */
  getState(): MemoryScheduleState;
}

export function createMemoryScheduler(deps: MemorySchedulerDeps): MemoryScheduler {
  const retryDelayMs = deps.retryDelayMs ?? MEMORY_RUN_RETRY_DELAY_MS;
  let state: MemoryScheduleState = DEFAULT_MEMORY_SCHEDULE_STATE;
  let stopped = true;
  let timer: unknown = undefined;
  let armedFor: Date | null = null;
  let retryAt: Date | null = null;
  let runInFlight: Promise<void> | null = null;

  const clearTimer = () => {
    if (timer !== undefined) {
      deps.timers.clear(timer);
      timer = undefined;
    }
    armedFor = null;
  };

  const report = (problem: MemorySchedulerProblem) => deps.onProblem?.(problem);

  const dueAt = (now: Date): Date | null => {
    // A failed run is retried at its retry time, ahead of the regular schedule.
    if (retryAt !== null) {
      return retryAt.getTime() <= now.getTime() ? now : retryAt;
    }
    const lastRun = state.lastRunAt === null ? null : new Date(state.lastRunAt);
    return nextMemoryRunAt(now, state, lastRun);
  };

  const arm = () => {
    clearTimer();
    if (stopped) return;
    const now = deps.now();
    const due = dueAt(now);
    if (due === null) return;
    if (due.getTime() <= now.getTime()) {
      void runOnce();
      return;
    }
    const delay = Math.min(due.getTime() - now.getTime(), MAX_TIMER_DELAY_MS);
    armedFor = due;
    // On wake-up: if the target time has been reached, run. Otherwise re-arm, which
    // covers the MAX_TIMER_DELAY_MS cap and clock changes.
    timer = deps.timers.set(() => {
      timer = undefined;
      armedFor = null;
      if (deps.now().getTime() >= due.getTime()) {
        void runOnce();
      } else {
        arm();
      }
    }, delay);
  };

  const runOnce = (): Promise<void> => {
    if (runInFlight) return runInFlight;
    runInFlight = (async () => {
      try {
        await deps.reorganize();
        retryAt = null;
        state = { ...state, lastRunAt: deps.now().toISOString() };
        await deps.store.save(state);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        report({ kind: "run-failed", message });
        retryAt = new Date(deps.now().getTime() + retryDelayMs);
      } finally {
        runInFlight = null;
        if (!stopped) arm();
      }
    })();
    return runInFlight;
  };

  return {
    async start() {
      const loaded = await deps.store.load();
      state = loaded.state;
      if (loaded.problem) report({ kind: "load", message: loaded.problem });
      stopped = false;
      arm();
    },
    stop() {
      stopped = true;
      clearTimer();
    },
    async configure(patch) {
      const next = validateMemoryScheduleConfig({ ...state, ...patch });
      if (!next.ok) return { ok: false, message: next.message };
      const updated: MemoryScheduleState = { ...state, ...next.config };
      state = updated;
      await deps.store.save(state);
      arm();
      return { ok: true, state };
    },
    runNow() {
      return runOnce();
    },
    nextRunAt() {
      if (stopped) return null;
      return armedFor ?? dueAt(deps.now());
    },
    getState() {
      return state;
    },
  };
}
