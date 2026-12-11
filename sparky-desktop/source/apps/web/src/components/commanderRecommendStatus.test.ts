import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
  clearCommanderRecommendStatus,
  COMMANDER_RECOMMEND_DONE_MS,
  isCommanderRecommendRunning,
  markCommanderRecommendDone,
  markCommanderRecommendRunning,
} from "./commanderRecommendStatus";

const THREAD = "thread-recommend-test";

describe("commander re-command status", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    clearCommanderRecommendStatus(THREAD);
    vi.useRealTimers();
  });

  it("tracks running and clears it", () => {
    expect(isCommanderRecommendRunning(THREAD)).toBe(false);
    markCommanderRecommendRunning(THREAD);
    expect(isCommanderRecommendRunning(THREAD)).toBe(true);
    clearCommanderRecommendStatus(THREAD);
    expect(isCommanderRecommendRunning(THREAD)).toBe(false);
  });

  it("leaves the running state when done is marked", () => {
    markCommanderRecommendRunning(THREAD);
    markCommanderRecommendDone(THREAD);
    expect(isCommanderRecommendRunning(THREAD)).toBe(false);
  });

  it("a new run cancels the pending done reset", () => {
    markCommanderRecommendDone(THREAD);
    vi.advanceTimersByTime(COMMANDER_RECOMMEND_DONE_MS - 1);
    markCommanderRecommendRunning(THREAD);
    // A new run supersedes the pending reset, so the done timer must not clear it.
    vi.advanceTimersByTime(COMMANDER_RECOMMEND_DONE_MS);
    expect(isCommanderRecommendRunning(THREAD)).toBe(true);
  });
});
