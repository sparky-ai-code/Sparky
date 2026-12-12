import { describe, expect, it } from "vite-plus/test";

import { resolveThreadRouteTarget } from "../../threadRoutes";
import {
  CHAT_DRAFT_ROUTE_ID,
  CHAT_THREAD_ROUTE_ID,
  findChatRouteMatch,
  focusRequestFromChatSearch,
  resolveChatStageTarget,
} from "./retainedChatStage.logic";

const threadTarget = resolveThreadRouteTarget({ environmentId: "env-1", threadId: "thread-1" });
const otherThreadTarget = resolveThreadRouteTarget({
  environmentId: "env-1",
  threadId: "thread-2",
});

describe("resolveChatStageTarget", () => {
  it("keeps the chat that was open rendered while the Settings route is open", () => {
    // Settings is a sibling route, so no chat route is matched here.
    expect(
      resolveChatStageTarget({
        pathname: "/settings/general",
        routeTarget: null,
        retainedTarget: threadTarget,
      }),
    ).toBe(threadTarget);
  });

  it("keeps the retained draft chat while Settings is open", () => {
    const draftTarget = resolveThreadRouteTarget({ draftId: "draft-1" });
    expect(
      resolveChatStageTarget({
        pathname: "/settings",
        routeTarget: null,
        retainedTarget: draftTarget,
      }),
    ).toBe(draftTarget);
  });

  it("prefers the matched chat route over the retained chat", () => {
    expect(
      resolveChatStageTarget({
        pathname: "/env-1/thread-2",
        routeTarget: otherThreadTarget,
        retainedTarget: threadTarget,
      }),
    ).toBe(otherThreadTarget);
  });

  it("shows no chat on other routes, so a stale chat never reappears behind Settings", () => {
    expect(
      resolveChatStageTarget({
        pathname: "/plugins",
        routeTarget: null,
        retainedTarget: threadTarget,
      }),
    ).toBeNull();
  });

  it("shows nothing behind Settings when no chat was open", () => {
    expect(
      resolveChatStageTarget({
        pathname: "/settings/general",
        routeTarget: null,
        retainedTarget: null,
      }),
    ).toBeNull();
  });

  it("does not treat a path that only starts with settings as the Settings route", () => {
    expect(
      resolveChatStageTarget({
        pathname: "/settingsish",
        routeTarget: null,
        retainedTarget: threadTarget,
      }),
    ).toBeNull();
  });
});

describe("findChatRouteMatch", () => {
  it("finds the server thread and draft chat routes and ignores Settings", () => {
    const threadMatch = { routeId: CHAT_THREAD_ROUTE_ID, params: {} };
    const draftMatch = { routeId: CHAT_DRAFT_ROUTE_ID, params: {} };
    const settingsMatch = { routeId: "/settings", params: {} };

    expect(findChatRouteMatch([{ routeId: "/", params: {} }, settingsMatch])).toBeNull();
    expect(findChatRouteMatch([settingsMatch, threadMatch])).toBe(threadMatch);
    expect(findChatRouteMatch([draftMatch])).toBe(draftMatch);
  });
});

describe("focusRequestFromChatSearch", () => {
  it("returns nothing without a search-hit message id", () => {
    expect(focusRequestFromChatSearch({})).toBeUndefined();
    expect(focusRequestFromChatSearch(undefined)).toBeUndefined();
  });

  it("uses the message id as the request id when no focus request id is set", () => {
    expect(focusRequestFromChatSearch({ messageId: "msg-1" })).toEqual({
      messageId: "msg-1",
      requestId: "msg-1",
    });
    expect(focusRequestFromChatSearch({ messageId: "msg-1", focusRequestId: "req-2" })).toEqual({
      messageId: "msg-1",
      requestId: "req-2",
    });
  });
});
