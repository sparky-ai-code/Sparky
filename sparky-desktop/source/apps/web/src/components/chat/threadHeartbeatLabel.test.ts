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

describe("heartbeat chip label", () => {
  it("formats durations compactly and never negative", () => {
    expect(formatHeartbeatSeconds(45)).toBe("45s");
    expect(formatHeartbeatSeconds(5400)).toBe("1h 30m");
    expect(formatHeartbeatSeconds(-30)).toBe("0s");
  });

  it("shows the countdown for a one-shot beat and the interval for a recurring one", () => {
    expect(heartbeatChipLabel(heartbeat({}), NOW_MS)).toBe("Wakes in 4m");
    expect(
      heartbeatChipLabel(
        heartbeat({ recurring: true, delaySeconds: 600, nextFireAt: "2026-12-10T12:03:00.000Z" }),
        NOW_MS,
      ),
    ).toBe("Every 10m · next in 3m");
  });
});
