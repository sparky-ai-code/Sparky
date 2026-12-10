import { ThreadId, type ThreadHeartbeat } from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";

import { formatHeartbeatSeconds, heartbeatChipLabel } from "./threadHeartbeatLabel.ts";

const NOW_MS = Date.parse("2026-12-10T12:00:00.000Z");

const heartbeat = (overrides: Partial<ThreadHeartbeat>): ThreadHeartbeat => ({
  threadId: ThreadId.make("thread-1"),
  prompt: "check the build",
  delaySeconds: 300,
  recurring: false,
  active: true,
  nextFireAt: "2026-12-10T12:04:00.000Z",
  lastFiredAt: null,
  lastSkippedAt: null,
  ...overrides,
});

describe("formatHeartbeatSeconds", () => {
  it("formats seconds, minutes, and hours compactly", () => {
    expect(formatHeartbeatSeconds(45)).toBe("45s");
    expect(formatHeartbeatSeconds(300)).toBe("5m");
    expect(formatHeartbeatSeconds(3600)).toBe("1h");
    expect(formatHeartbeatSeconds(5400)).toBe("1h 30m");
  });

  it("never shows a negative countdown", () => {
    expect(formatHeartbeatSeconds(-30)).toBe("0s");
  });
});

describe("heartbeatChipLabel", () => {
  it("shows the countdown for a one-shot beat", () => {
    expect(heartbeatChipLabel(heartbeat({}), NOW_MS)).toBe("Wakes in 4m");
  });

  it("shows the interval and the next countdown for a recurring beat", () => {
    const label = heartbeatChipLabel(
      heartbeat({ recurring: true, delaySeconds: 600, nextFireAt: "2026-12-10T12:03:00.000Z" }),
      NOW_MS,
    );
    expect(label).toBe("Every 10m · next in 3m");
  });
});
