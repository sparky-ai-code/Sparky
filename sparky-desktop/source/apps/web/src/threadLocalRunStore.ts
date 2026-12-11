import type { TurnId } from "@sparky/contracts";
import { create } from "zustand";

/**
 * A run the local client started by sending a message in a thread. It exists
 * before the backend has started a turn, so the sidebar can show elapsed time
 * from the moment of the send instead of waiting for the server.
 */
export interface ThreadLocalRun {
  /** Client clock time at which the user sent the message. */
  startedAt: string;
  /** Latest turn id at send time. A different turn id means the backend has acknowledged this run. */
  baselineTurnId: TurnId | null;
}

interface ThreadLocalRunStoreState {
  byThreadKey: Record<string, ThreadLocalRun>;
  setThreadLocalRun: (threadKey: string, run: ThreadLocalRun) => void;
  clearThreadLocalRun: (threadKey: string) => void;
}

export const useThreadLocalRunStore = create<ThreadLocalRunStoreState>()((set) => ({
  byThreadKey: {},
  setThreadLocalRun: (threadKey, run) =>
    set((state) => {
      const existing = state.byThreadKey[threadKey];
      if (
        existing &&
        existing.startedAt === run.startedAt &&
        existing.baselineTurnId === run.baselineTurnId
      ) {
        return state;
      }
      return { byThreadKey: { ...state.byThreadKey, [threadKey]: run } };
    }),
  clearThreadLocalRun: (threadKey) =>
    set((state) => {
      if (!(threadKey in state.byThreadKey)) {
        return state;
      }
      const next = { ...state.byThreadKey };
      delete next[threadKey];
      return { byThreadKey: next };
    }),
}));
