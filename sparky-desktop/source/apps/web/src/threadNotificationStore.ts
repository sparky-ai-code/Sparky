import type { TurnId } from "@sparky/contracts";
import { create } from "zustand";

// Unread thread notifications behind the app badge. A thread counts as unread
// from the moment its turn finishes until the user views it in a focused
// window. The set lives in memory, so it resets on restart.

function isDocumentFocused(): boolean {
  return typeof document !== "undefined" && document.hasFocus();
}

interface ThreadNotificationState {
  readonly pendingThreadKeys: ReadonlySet<string>;
  readonly viewedThreadKey: string | null;
  // Finished turns whose final reply text has not been claimed yet. A thread
  // can have several at once if turns finish faster than replies load.
  readonly awaitingReplyTurnIdsByThreadKey: Readonly<Record<string, ReadonlyArray<TurnId>>>;
  readonly recordFinishedThread: (threadKey: string) => void;
  readonly setViewedThreadKey: (threadKey: string | null) => void;
  readonly acknowledgeViewedThread: () => void;
  readonly addAwaitingReply: (threadKey: string, turnId: TurnId) => void;
  /** Returns true only for the first caller that claims this turn's pending reply. */
  readonly claimAwaitingReply: (threadKey: string, turnId: TurnId) => boolean;
}

function withoutKey(keys: ReadonlySet<string>, key: string): ReadonlySet<string> {
  if (!keys.has(key)) return keys;
  const next = new Set(keys);
  next.delete(key);
  return next;
}

export const useThreadNotificationStore = create<ThreadNotificationState>()((set, get) => ({
  pendingThreadKeys: new Set<string>(),
  viewedThreadKey: null,
  awaitingReplyTurnIdsByThreadKey: {},
  recordFinishedThread: (threadKey) => {
    // A thread the user is already looking at, in a focused window, is not unread.
    if (get().viewedThreadKey === threadKey && isDocumentFocused()) return;
    if (get().pendingThreadKeys.has(threadKey)) return;
    set({ pendingThreadKeys: new Set([...get().pendingThreadKeys, threadKey]) });
  },
  setViewedThreadKey: (threadKey) => {
    set({ viewedThreadKey: threadKey });
    if (threadKey !== null && isDocumentFocused()) {
      set({ pendingThreadKeys: withoutKey(get().pendingThreadKeys, threadKey) });
    }
  },
  acknowledgeViewedThread: () => {
    const viewed = get().viewedThreadKey;
    if (viewed === null) return;
    set({ pendingThreadKeys: withoutKey(get().pendingThreadKeys, viewed) });
  },
  addAwaitingReply: (threadKey, turnId) => {
    const current = get().awaitingReplyTurnIdsByThreadKey[threadKey] ?? [];
    if (current.includes(turnId)) return;
    set({
      awaitingReplyTurnIdsByThreadKey: {
        ...get().awaitingReplyTurnIdsByThreadKey,
        [threadKey]: [...current, turnId],
      },
    });
  },
  claimAwaitingReply: (threadKey, turnId) => {
    const current = get().awaitingReplyTurnIdsByThreadKey[threadKey] ?? [];
    if (!current.includes(turnId)) return false;
    const remaining = current.filter((id) => id !== turnId);
    const next = { ...get().awaitingReplyTurnIdsByThreadKey };
    if (remaining.length === 0) {
      delete next[threadKey];
    } else {
      next[threadKey] = remaining;
    }
    set({ awaitingReplyTurnIdsByThreadKey: next });
    return true;
  },
}));
