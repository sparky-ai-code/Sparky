// @effect-diagnostics globalDate:off
/**
 * Shared test harness for the Commander feature. Used only by tests; it is not
 * imported by the app. Everything is in memory: no disk, no network, no real
 * timers. The clock only moves when a test advances it.
 *
 * @module commander/testHarness
 */
import type { MemoryScheduleState, MemoryScheduleStore, TimerPort } from "./memorySchedule.ts";
import { DEFAULT_MEMORY_SCHEDULE_STATE, parseMemoryScheduleState } from "./memorySchedule.ts";
import type {
  SettingChangeLogEntry,
  SettingsActivityLog,
  SettingsBackend,
  SettingsSurface,
} from "./settingsActions.ts";

/** A clock the test controls. */
export interface FakeClock {
  now(): Date;
  set(date: Date): void;
  advance(ms: number): void;
}

export function createFakeClock(start: Date): FakeClock {
  let current = start.getTime();
  return {
    now: () => new Date(current),
    set: (date) => {
      current = date.getTime();
    },
    advance: (ms) => {
      current += ms;
    },
  };
}

interface PendingTimer {
  readonly id: number;
  readonly dueAt: number;
  readonly callback: () => void;
}

/**
 * Timers that fire only when the test calls `runDueTimers(clock)`. Keeps timing
 * deterministic: nothing runs until the test says so.
 */
export interface FakeTimers extends TimerPort {
  pending(): readonly PendingTimer[];
  /** Fire every timer whose due time has passed on the clock, in due order. */
  runDueTimers(clock: FakeClock): number;
}

export function createFakeTimers(clock: FakeClock): FakeTimers {
  let nextId = 1;
  let timers: PendingTimer[] = [];
  return {
    set(callback, delayMs) {
      const id = nextId++;
      timers.push({ id, dueAt: clock.now().getTime() + delayMs, callback });
      return id;
    },
    clear(handle) {
      timers = timers.filter((timer) => timer.id !== handle);
    },
    pending: () => [...timers],
    runDueTimers(c) {
      let fired = 0;
      for (;;) {
        const now = c.now().getTime();
        const due = timers
          .filter((timer) => timer.dueAt <= now)
          .sort((a, b) => a.dueAt - b.dueAt)[0];
        if (!due) return fired;
        timers = timers.filter((timer) => timer.id !== due.id);
        due.callback();
        fired += 1;
      }
    },
  };
}

/** In-memory settings documents, one per surface, with a read/write counter. */
export interface FakeSettingsBackend extends SettingsBackend {
  readonly documents: Record<SettingsSurface, Record<string, unknown>>;
  readonly writes: ReadonlyArray<{
    surface: SettingsSurface;
    path: readonly string[];
    value: unknown;
  }>;
  failWritesWith: Error | null;
}

export function createFakeSettingsBackend(
  seed: Partial<Record<SettingsSurface, Record<string, unknown>>> = {},
): FakeSettingsBackend {
  const documents: Record<SettingsSurface, Record<string, unknown>> = {
    server: seed.server ?? {},
    client: seed.client ?? {},
    appearance: seed.appearance ?? {},
  };
  const writes: Array<{ surface: SettingsSurface; path: readonly string[]; value: unknown }> = [];
  const backend: FakeSettingsBackend = {
    documents,
    writes,
    failWritesWith: null,
    async read(surface, path) {
      let node: unknown = documents[surface];
      for (const segment of path) {
        if (typeof node !== "object" || node === null) return undefined;
        node = (node as Record<string, unknown>)[segment];
      }
      return node;
    },
    async write(surface, path, value) {
      if (backend.failWritesWith) throw backend.failWritesWith;
      let node = documents[surface] as Record<string, unknown>;
      for (const segment of path.slice(0, -1)) {
        const child = node[segment];
        if (typeof child !== "object" || child === null) node[segment] = {};
        node = node[segment] as Record<string, unknown>;
      }
      node[path[path.length - 1] as string] = value;
      writes.push({ surface, path, value });
    },
  };
  return backend;
}

/** Activity log that keeps entries in memory. */
export interface FakeActivityLog extends SettingsActivityLog {
  readonly entries: SettingChangeLogEntry[];
  failAppendWith: Error | null;
}

export function createFakeActivityLog(): FakeActivityLog {
  const entries: SettingChangeLogEntry[] = [];
  const log: FakeActivityLog = {
    entries,
    failAppendWith: null,
    async append(entry) {
      if (log.failAppendWith) throw log.failAppendWith;
      entries.push(entry);
    },
  };
  return log;
}

/** Schedule store kept in memory. Can be seeded with raw JSON to simulate a corrupt file. */
export interface FakeScheduleStore extends MemoryScheduleStore {
  readonly saves: MemoryScheduleState[];
  stored: unknown;
}

export function createFakeScheduleStore(initial: unknown = undefined): FakeScheduleStore {
  const saves: MemoryScheduleState[] = [];
  const store: FakeScheduleStore = {
    saves,
    stored: initial,
    async load() {
      if (store.stored === undefined) return { state: DEFAULT_MEMORY_SCHEDULE_STATE };
      return parseMemoryScheduleState(store.stored);
    },
    async save(state) {
      saves.push(state);
      store.stored = state;
    },
    async remove() {
      store.stored = undefined;
    },
  };
  return store;
}
