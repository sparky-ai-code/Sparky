import type { TurnId } from "@sparky/contracts";
import { create } from "zustand";

// Unread thread notifications behind the app badge. A thread counts as unread
// from the moment its finished-turn notification is raised until the user
// views it in a focused window. The set lives in memory, so it resets on restart.

function isDocumentFocused(): boolean {
  return typeof document !== "undefined" && document.hasFocus();
}

interface ThreadNotificationState {
  readonly pendingThreadKeys: ReadonlySet<string>;
  readonly viewedThreadKey: string | null;
  // Threads whose turn completed and are waiting for the final reply text to load.
  readonly awaitingReplyByThreadKey: Readonly<Record<string, TurnId>>;
  readonly recordFinishedThread: (threadKey: string) => void;
  readonly setViewedThreadKey: (threadKey: string | null) => void;
  readonly acknowledgeViewedThread: () => void;
  readonly setAwaitingReply: (threadKey: string, turnId: TurnId) => void;
  /** Returns true only for the first caller that claims the pending reply for this turn. */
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
  awaitingReplyByThreadKey: {},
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
  setAwaitingReply: (threadKey, turnId) => {
    set({ awaitingReplyByThreadKey: { ...get().awaitingReplyByThreadKey, [threadKey]: turnId } });
  },
  claimAwaitingReply: (threadKey, turnId) => {
    const awaiting = get().awaitingReplyByThreadKey;
    if (awaiting[threadKey] !== turnId) return false;
    const { [threadKey]: _claimed, ...rest } = awaiting;
    set({ awaitingReplyByThreadKey: rest });
    return true;
  },
}));
