import { scopeThreadRef } from "@sparky/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";

import { DraftId } from "../../composerDraftStore";
import {
  isCommanderTabImageDataUrl,
  nextThreadTabOnClose,
  normalizeOpenThreadTabs,
  OPEN_THREAD_TAB_LIMIT,
  rememberThreadTab,
  resolveThreadTabIdentity,
  threadTabFocusIndex,
  threadTabKey,
  type OpenThreadTab,
} from "./threadTabs.logic";

function thread(id: string, env = "main"): OpenThreadTab {
  return {
    kind: "server",
    threadRef: scopeThreadRef(EnvironmentId.make(env), ThreadId.make(id)),
  };
}

describe("thread tabs", () => {
  it("does not duplicate, reorder, or rewrite the open list on revisiting a tab", () => {
    const tabs = [thread("a"), thread("b")];
    expect(rememberThreadTab(tabs, thread("a"))).toBe(tabs);
  });

  it("keeps unrelated environments separate, despite identical thread ids", () => {
    const local = thread("a");
    const remote = thread("a", "remote");
    expect(rememberThreadTab([local], remote)).toEqual([local, remote]);
  });

  it("promotes a draft without creating a duplicate or changing its slot", () => {
    const sent = thread("b");
    const draft: OpenThreadTab = {
      kind: "draft",
      threadRef: sent.threadRef,
      draftId: DraftId.make("draft-1"),
    };
    const tabs = [thread("a"), draft, thread("c")];
    expect(threadTabKey(draft)).toBe(threadTabKey(sent));
    expect(rememberThreadTab(tabs, sent)).toEqual([tabs[0], sent, tabs[2]]);
  });

  it("bounds restored state and keeps the newest distinct thread open", () => {
    const tabs = Array.from({ length: 30 }, (_, i) => thread(String(i)));
    const newest = thread("latest");
    const result = normalizeOpenThreadTabs([...tabs, newest, newest]);
    expect(result).toHaveLength(OPEN_THREAD_TAB_LIMIT - 1);
    expect(result.at(-1)).toEqual(newest);
  });

  it("picks the nearest remaining tab or an empty workspace", () => {
    const tabs = [{ key: "a" }, { key: "b" }, { key: "c" }];
    expect(nextThreadTabOnClose(tabs, "b")).toBe(tabs[2]);
    expect(nextThreadTabOnClose(tabs, "c")).toBe(tabs[1]);
    expect(nextThreadTabOnClose(tabs.slice(0, 1), "a")).toBeNull();
    expect(nextThreadTabOnClose(tabs, "removed")).toBeNull();
  });

  it("wraps keyboard focus and respects RTL", () => {
    expect(threadTabFocusIndex("ArrowRight", 4, 5, false)).toBe(0);
    expect(threadTabFocusIndex("ArrowRight", 0, 5, true)).toBe(4);
    expect(threadTabFocusIndex("Home", 2, 5, false)).toBe(0);
    expect(threadTabFocusIndex("End", 1, 5, false)).toBe(4);
    expect(threadTabFocusIndex("Enter", 2, 5, false)).toBeNull();
  });
});

describe("thread tab identity", () => {
  it("shows the server model, not a different unsent composer choice", () => {
    expect(
      resolveThreadTabIdentity({
        routeKind: "server",
        commanderIcon: null,
        serverModel: "claude-sonnet-5-5",
        draftModel: "gpt-5.6-sol",
      }),
    ).toEqual({
      kind: "model",
      model: "claude-sonnet-5-5",
      description: "Model: claude-sonnet-5-5",
    });
  });

  it("shows the chosen commander icon before the server model", () => {
    const icon = { kind: "lucide", name: "star" } as const;
    expect(
      resolveThreadTabIdentity({
        routeKind: "server",
        commanderIcon: icon,
        serverModel: "gpt-5.6-sol",
      }),
    ).toEqual({ kind: "commander", icon, description: "Commander" });
  });

  it("shows a draft's own choice or stays neutral without borrowing the server model", () => {
    const input = { routeKind: "draft", commanderIcon: null, serverModel: "gpt-5.6-sol" } as const;
    expect(resolveThreadTabIdentity(input)).toEqual({ kind: "thread" });
    expect(resolveThreadTabIdentity({ ...input, draftModel: "gemini-3-pro" })).toMatchObject({
      kind: "model",
      description: "Draft model: gemini-3-pro",
    });
  });

  it("accepts inline raster avatars and rejects remote URLs, SVG, and overlarge data", () => {
    expect(isCommanderTabImageDataUrl("data:image/png;base64,iVBORw==")).toBe(true);
    expect(isCommanderTabImageDataUrl("https://example.org/avatar.png")).toBe(false);
    expect(isCommanderTabImageDataUrl("data:image/svg+xml;base64,PHN2Zw==")).toBe(false);
    expect(isCommanderTabImageDataUrl("data:image/png;base64," + "a".repeat(400_000))).toBe(false);
  });
});
