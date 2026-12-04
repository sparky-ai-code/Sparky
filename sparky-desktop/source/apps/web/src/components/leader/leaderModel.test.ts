import { describe, expect, it } from "vite-plus/test";

import {
  LEADER_REORGANIZE_INTERVAL_MS,
  deriveLeaderAvatarState,
  describeLeaderActivity,
  isLeaderReorganizeDue,
} from "./leaderModel";

const NOW = Date.parse("2026-12-10T12:00:00.000Z");

describe("isLeaderReorganizeDue", () => {
  it("is due immediately when the leader has never reorganized", () => {
    expect(isLeaderReorganizeDue(null, NOW, false)).toBe(true);
  });

  it("treats an unreadable timestamp as never reorganized", () => {
    expect(isLeaderReorganizeDue("not-a-date", NOW, false)).toBe(true);
  });

  it("is due exactly at the 48 hour mark and not a moment before", () => {
    const exactly = new Date(NOW - LEADER_REORGANIZE_INTERVAL_MS).toISOString();
    const justBefore = new Date(NOW - LEADER_REORGANIZE_INTERVAL_MS + 1).toISOString();
    expect(isLeaderReorganizeDue(exactly, NOW, false)).toBe(true);
    expect(isLeaderReorganizeDue(justBefore, NOW, false)).toBe(false);
  });

  it("never reorganizes while the leader is busy, even when overdue", () => {
    const longAgo = new Date(NOW - 10 * LEADER_REORGANIZE_INTERVAL_MS).toISOString();
    expect(isLeaderReorganizeDue(longAgo, NOW, true)).toBe(false);
  });
});

describe("deriveLeaderAvatarState", () => {
  it("maps turn states to avatar states", () => {
    expect(deriveLeaderAvatarState("running")).toBe("working");
    expect(deriveLeaderAvatarState("error")).toBe("blocked");
    expect(deriveLeaderAvatarState("completed")).toBe("done");
    expect(deriveLeaderAvatarState("interrupted")).toBe("idle");
    expect(deriveLeaderAvatarState(null)).toBe("idle");
    expect(deriveLeaderAvatarState(undefined)).toBe("idle");
  });
});

describe("describeLeaderActivity", () => {
  it("names the collaboration tool being used", () => {
    expect(
      describeLeaderActivity({
        kind: "tool.started",
        summary: "Tool call",
        payload: { toolName: "sparky_thread_message" },
      }),
    ).toBe("Messaging a thread");
    expect(
      describeLeaderActivity({
        kind: "tool.started",
        summary: "sparky_thread_create",
        payload: {},
      }),
    ).toBe("Starting a new thread");
  });

  it("falls back to a generic line for unknown tools", () => {
    expect(
      describeLeaderActivity({ kind: "tool.started", summary: "Tool call", payload: {} }),
    ).toBe("Working on it");
  });

  it("surfaces errors and pending questions, and stays quiet on routine completions", () => {
    expect(describeLeaderActivity({ kind: "runtime.error", summary: "boom" })).toContain("snag");
    expect(describeLeaderActivity({ kind: "user-input.requested", summary: "Question" })).toBe(
      "Waiting for your answer",
    );
    expect(describeLeaderActivity({ kind: "tool.completed", summary: "done" })).toBeNull();
  });

  it("uses task progress text, capped to a bubble length", () => {
    expect(describeLeaderActivity({ kind: "task.progress", summary: "  Reading files  " })).toBe(
      "Reading files",
    );
    expect(
      describeLeaderActivity({ kind: "task.progress", summary: "x".repeat(500) })?.length,
    ).toBe(120);
  });
});
