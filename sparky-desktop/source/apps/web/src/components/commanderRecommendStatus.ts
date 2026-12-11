import { useSyncExternalStore } from "react";

export type CommanderRecommendStatus = "running" | "done";

/** How long the "done" label stays in the thread three-dot menu before it returns to "Re-command". */
export const COMMANDER_RECOMMEND_DONE_MS = 1500;

const statusByThread = new Map<string, CommanderRecommendStatus>();
const resetTimers = new Map<string, ReturnType<typeof setTimeout>>();
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function setStatus(threadId: string, status: CommanderRecommendStatus | null) {
  const timer = resetTimers.get(threadId);
  if (timer !== undefined) {
    clearTimeout(timer);
    resetTimers.delete(threadId);
  }
  if (status === null) {
    statusByThread.delete(threadId);
  } else {
    statusByThread.set(threadId, status);
  }
  emit();
}

export function isCommanderRecommendRunning(threadId: string): boolean {
  return statusByThread.get(threadId) === "running";
}

export function markCommanderRecommendRunning(threadId: string) {
  setStatus(threadId, "running");
}

/** Shows "done" briefly, then returns the menu item to its normal label. */
export function markCommanderRecommendDone(threadId: string) {
  setStatus(threadId, "done");
  resetTimers.set(
    threadId,
    setTimeout(() => {
      resetTimers.delete(threadId);
      setStatus(threadId, null);
    }, COMMANDER_RECOMMEND_DONE_MS),
  );
}

export function clearCommanderRecommendStatus(threadId: string) {
  setStatus(threadId, null);
}

export function useCommanderRecommendStatus(threadId: string): CommanderRecommendStatus | null {
  return useSyncExternalStore(
    subscribe,
    () => statusByThread.get(threadId) ?? null,
    () => null,
  );
}
