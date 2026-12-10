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
  it("accepts integer seconds from 60 through 3600 inclusive", () => {
    expect(isValidThreadHeartbeatDelay(60)).toBe(true);
    expect(isValidThreadHeartbeatDelay(3600)).toBe(true);
    expect(isValidThreadHeartbeatDelay(300)).toBe(true);
  });

  it("rejects values outside the bounds and non-integers", () => {
    expect(isValidThreadHeartbeatDelay(59)).toBe(false);
    expect(isValidThreadHeartbeatDelay(3601)).toBe(false);
    expect(isValidThreadHeartbeatDelay(90.5)).toBe(false);
    expect(isValidThreadHeartbeatDelay(Number.NaN)).toBe(false);
    expect(isValidThreadHeartbeatDelay(0)).toBe(false);
  });
});

describe("heartbeat timing", () => {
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

  it("fires a due one-shot beat on an idle thread and deactivates it", () => {
    const decision = decideThreadHeartbeatTick({
      schedule: { delaySeconds: 60, recurring: false, nextFireAt: NOW },
      nowIso: NOW,
      thread: idle,
    });
    expect(decision).toEqual({ kind: "fire", active: false, nextFireAt: NOW });
  });

  it("fires a due recurring beat and measures the next interval from now", () => {
    // Due 40 minutes late after downtime: one fire, next beat one interval from now.
    const decision = decideThreadHeartbeatTick({
      schedule: {
        delaySeconds: 300,
        recurring: true,
        nextFireAt: "2026-12-10T11:20:00.000Z",
      },
      nowIso: NOW,
      thread: idle,
    });
    expect(decision).toEqual({
      kind: "fire",
      active: true,
      nextFireAt: "2026-12-10T12:05:00.000Z",
    });
  });

  it("skips a due beat on a running thread without sending anything", () => {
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
