import type { TurnId } from "@sparky/contracts";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import { useThreadNotificationStore } from "./threadNotificationStore";

const turn = (id: string) => id as TurnId;

describe("useThreadNotificationStore", () => {
  beforeEach(() => {
    useThreadNotificationStore.setState({
      pendingThreadKeys: new Set<string>(),
      viewedThreadKey: null,
      awaitingReplyTurnIdsByThreadKey: {},
    });
  });

  it("counts a finished thread as unread, once", () => {
    const store = useThreadNotificationStore.getState();
    store.recordFinishedThread("env:thread-a");
    store.recordFinishedThread("env:thread-a");
    store.recordFinishedThread("env:thread-b");

    expect([...useThreadNotificationStore.getState().pendingThreadKeys]).toEqual([
      "env:thread-a",
      "env:thread-b",
    ]);
  });

  it("clears the viewed thread's unread mark only once the window is focused", () => {
    const store = useThreadNotificationStore.getState();
    store.recordFinishedThread("env:thread-a");
    // Tests run without a focused document, so viewing the thread must not clear it yet.
    store.setViewedThreadKey("env:thread-a");

    expect(useThreadNotificationStore.getState().pendingThreadKeys.has("env:thread-a")).toBe(true);
  });

  it("claims each pending reply exactly once for its own turn", () => {
    const store = useThreadNotificationStore.getState();
    store.addAwaitingReply("env:thread-a", turn("turn-1"));
    store.addAwaitingReply("env:thread-a", turn("turn-2"));
    store.addAwaitingReply("env:thread-a", turn("turn-2"));

    // A later turn finishing must not cancel an earlier turn's claim.
    expect(useThreadNotificationStore.getState().awaitingReplyTurnIdsByThreadKey).toEqual({
      "env:thread-a": [turn("turn-1"), turn("turn-2")],
    });
    expect(store.claimAwaitingReply("env:thread-a", turn("turn-3"))).toBe(false);
    expect(store.claimAwaitingReply("env:thread-a", turn("turn-1"))).toBe(true);
    expect(store.claimAwaitingReply("env:thread-a", turn("turn-1"))).toBe(false);
    expect(store.claimAwaitingReply("env:thread-a", turn("turn-2"))).toBe(true);
    expect(useThreadNotificationStore.getState().awaitingReplyTurnIdsByThreadKey).toEqual({});
  });
});
