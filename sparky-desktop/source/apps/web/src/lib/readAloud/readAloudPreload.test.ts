import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { startReadAloudPreload } from "./readAloudPreload";

describe("startReadAloudPreload", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("loads once and does not retry when the load succeeds", async () => {
    const load = vi.fn(() => Promise.resolve(["F2"]));
    startReadAloudPreload(load, [1_000]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("retries a failed load after each delay, then gives up", async () => {
    const load = vi.fn(() => Promise.reject(new Error("offline")));
    startReadAloudPreload(load, [1_000, 2_000]);

    await vi.advanceTimersByTimeAsync(0);
    expect(load).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(load).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(2_000);
    expect(load).toHaveBeenCalledTimes(3);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("stops retrying once cancelled", async () => {
    const load = vi.fn(() => Promise.reject(new Error("offline")));
    const cancel = startReadAloudPreload(load, [1_000]);

    await vi.advanceTimersByTimeAsync(0);
    cancel();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(load).toHaveBeenCalledTimes(1);
  });
});
