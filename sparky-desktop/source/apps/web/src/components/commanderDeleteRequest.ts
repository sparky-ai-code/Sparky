import { useSyncExternalStore } from "react";

/** The Commander whose delete dialog is open. One dialog host reads this, so no menu owns dialog state. */
let deleteTargetThreadId: string | null = null;
const listeners = new Set<() => void>();

export function requestCommanderDelete(threadId: string | null): void {
  deleteTargetThreadId = threadId;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useCommanderDeleteTarget(): string | null {
  return useSyncExternalStore(subscribe, () => deleteTargetThreadId, () => null);
}
