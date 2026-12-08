// @effect-diagnostics nodeBuiltinImport:off globalTimers:off
/**
 * Owns one memory schedule per Commander and ties it to the Commander lifecycle
 * (spec sections 2 and 6):
 *
 * - promote -> start the Commander's 05:00 daily reorganization
 * - un-command -> stop it; the schedule file is kept
 * - delete -> stop it and remove the schedule file
 * - server startup -> start the schedule for every active Commander
 *
 * Each schedule lives in the Commander's own folder under the store root, so
 * Commanders never share a schedule. Nothing here depends on the machine:
 * the root comes from the caller, and timers and the clock are injected.
 *
 * @module commander/memoryScheduleManager
 */
import { CommanderError } from "@sparky/contracts";
import * as NodePath from "node:path";

import type { CommanderAutomationListener } from "./commanderStore.ts";
import {
  createJsonMemoryScheduleStore,
  createMemoryScheduler,
  type MemoryScheduleConfig,
  type MemoryScheduler,
  type MemorySchedulerProblem,
  type TimerPort,
} from "./memorySchedule.ts";

export const COMMANDER_SCHEDULE_FILE_NAME = "schedule.json";

export interface MemoryScheduleManagerDeps {
  /** Same root directory the Commander store uses. */
  readonly rootDir: string;
  /** Runs one reorganization for a Commander, normally `store.reorganizeMemory`. */
  readonly reorganize: (threadId: string) => Promise<unknown>;
  readonly now: () => Date;
  readonly timers: TimerPort;
  readonly onProblem?: (threadId: string, problem: MemorySchedulerProblem) => void;
  readonly retryDelayMs?: number;
}

export interface MemoryScheduleManager {
  /** Listener to pass to `addCommanderAutomationListener`. */
  readonly listener: CommanderAutomationListener;
  /** Start (or resume) one Commander's schedule. Safe to call twice. */
  start(threadId: string): Promise<void>;
  /** Stop one Commander's schedule. The file is kept. */
  stop(threadId: string): void;
  /** Stop and delete one Commander's schedule file. */
  deleteState(threadId: string): Promise<void>;
  /** Start the schedule for each active Commander at server startup. */
  startActive(threadIds: readonly string[]): Promise<void>;
  /** Change the time, interval, or enabled flag for one Commander. */
  configure(
    threadId: string,
    patch: Partial<MemoryScheduleConfig>,
  ): ReturnType<MemoryScheduler["configure"]>;
  nextRunAt(threadId: string): Date | null;
}

// Thread IDs become folder names, so reject anything that could escape the root.
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

function assertSafeId(threadId: string): void {
  if (!SAFE_ID.test(threadId) || threadId.includes("..")) {
    throw new CommanderError({
      operation: "memory.schedule",
      reason: "invalid-input",
      message: `Invalid Commander id for a memory schedule: ${threadId}`,
    });
  }
}

export function createMemoryScheduleManager(deps: MemoryScheduleManagerDeps): MemoryScheduleManager {
  const schedulers = new Map<string, MemoryScheduler>();
  const started = new Set<string>();

  const pathFor = (threadId: string) =>
    NodePath.join(deps.rootDir, threadId, COMMANDER_SCHEDULE_FILE_NAME);

  const schedulerFor = (threadId: string): MemoryScheduler => {
    assertSafeId(threadId);
    const existing = schedulers.get(threadId);
    if (existing) return existing;
    const scheduler = createMemoryScheduler({
      store: createJsonMemoryScheduleStore(pathFor(threadId)),
      now: deps.now,
      timers: deps.timers,
      reorganize: async () => {
        await deps.reorganize(threadId);
      },
      onProblem: (problem) => deps.onProblem?.(threadId, problem),
      ...(deps.retryDelayMs !== undefined ? { retryDelayMs: deps.retryDelayMs } : {}),
    });
    schedulers.set(threadId, scheduler);
    return scheduler;
  };

  const start = async (threadId: string): Promise<void> => {
    assertSafeId(threadId);
    if (started.has(threadId)) return;
    started.add(threadId);
    await schedulerFor(threadId).start();
  };

  const stop = (threadId: string): void => {
    started.delete(threadId);
    schedulers.get(threadId)?.stop();
  };

  const deleteState = async (threadId: string): Promise<void> => {
    stop(threadId);
    schedulers.delete(threadId);
    assertSafeId(threadId);
    await createJsonMemoryScheduleStore(pathFor(threadId)).remove();
  };

  return {
    listener: {
      startAutomation: start,
      stopAutomation: stop,
      deleteAutomationState: deleteState,
    },
    start,
    stop,
    deleteState,
    async startActive(threadIds) {
      for (const threadId of threadIds) {
        await start(threadId);
      }
    },
    configure(threadId, patch) {
      return schedulerFor(threadId).configure(patch);
    },
    nextRunAt(threadId) {
      return schedulers.get(threadId)?.nextRunAt() ?? null;
    },
  };
}

/** Real timers for production use. */
export const systemTimers: TimerPort = {
  set: (callback, delayMs) => setTimeout(callback, delayMs),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};
