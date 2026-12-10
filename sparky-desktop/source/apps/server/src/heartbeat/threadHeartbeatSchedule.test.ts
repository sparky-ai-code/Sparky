import { describe, expect, it } from "vite-plus/test";

import {
  THREAD_HEARTBEAT_RETRY_SECONDS,
  addSecondsIso,
  decideThreadHeartbeatTick,
  initialThreadHeartbeatFireAt,
  isValidThreadHeartbeatDelay,
} from "./threadHeartbeatSchedule.ts";

const NOW = "2026-12-10T12:00:00.000Z";
const idle = { running: false };
const running = { running: true };

describe("heartbeat delay bounds", () => {
  it("accepts integer seconds from 60 through 3600 and rejects the rest", () => {
    for (const ok of [60, 300, 3600]) expect(isValidThreadHeartbeatDelay(ok)).toBe(true);
    for (const bad of [0, 59, 3601, 90.5, Number.NaN]) {
      expect(isValidThreadHeartbeatDelay(bad)).toBe(false);
    }
  });

  it("first fires after the delay from creation", () => {
    expect(initialThreadHeartbeatFireAt(NOW, 120)).toBe("2026-12-10T12:02:00.000Z");
  });
});

describe("decideThreadHeartbeatTick", () => {
  it("waits until the fire time", () => {
    const decision = decideThreadHeartbeatTick({
      schedule: { delaySeconds: 60, recurring: false, nextFireAt: "2026-12-10T12:00:30.000Z" },
      nowIso: NOW,
      thread: idle,
    });
    expect(decision).toEqual({ kind: "wait" });
  });

  it("fires a due one-shot once and deactivates it", () => {
    const decision = decideThreadHeartbeatTick({
      schedule: { delaySeconds: 60, recurring: false, nextFireAt: NOW },
      nowIso: NOW,
      thread: idle,
    });
    expect(decision).toEqual({ kind: "fire", active: false, nextFireAt: NOW });
  });

  it("fires a late recurring beat once and measures the next interval from now", () => {
    // Due 40 minutes ago after downtime: one fire, not a replay of every missed beat.
    const decision = decideThreadHeartbeatTick({
      schedule: { delaySeconds: 300, recurring: true, nextFireAt: "2026-12-10T11:20:00.000Z" },
      nowIso: NOW,
      thread: idle,
    });
    expect(decision).toEqual({
      kind: "fire",
      active: true,
      nextFireAt: "2026-12-10T12:05:00.000Z",
    });
  });

  it("skips a recurring beat on a running thread and waits one interval", () => {
    const decision = decideThreadHeartbeatTick({
      schedule: { delaySeconds: 600, recurring: true, nextFireAt: NOW },
      nowIso: NOW,
      thread: running,
    });
    expect(decision).toEqual({ kind: "skip", nextFireAt: "2026-12-10T12:10:00.000Z" });
  });

  it("retries a one-shot beat on a running thread after the retry delay", () => {
    const decision = decideThreadHeartbeatTick({
      schedule: { delaySeconds: 3600, recurring: false, nextFireAt: NOW },
      nowIso: NOW,
      thread: running,
    });
    expect(decision).toEqual({
      kind: "skip",
      nextFireAt: addSecondsIso(NOW, THREAD_HEARTBEAT_RETRY_SECONDS),
    });
  });

  it("stops a due beat whose thread is gone or archived", () => {
    const decision = decideThreadHeartbeatTick({
      schedule: { delaySeconds: 60, recurring: true, nextFireAt: NOW },
      nowIso: NOW,
      thread: null,
    });
    expect(decision).toEqual({ kind: "stop" });
  });
});
