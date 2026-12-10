import type { OrchestrationThreadActivity } from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";

import { deriveThreadUsageSummary, formatThreadCostUsd } from "./threadUsage.logic";

function usageActivity(
  payload: Record<string, unknown>,
  id = "activity",
): OrchestrationThreadActivity {
  return {
    id,
    tone: "info",
    kind: "context-window.updated",
    summary: "Context window updated",
    payload,
    turnId: null,
    createdAt: "2026-01-01T00:00:00.000Z",
  } as unknown as OrchestrationThreadActivity;
}

describe("deriveThreadUsageSummary", () => {
  it("sums per-request usage across activities and prices it", () => {
    const summary = deriveThreadUsageSummary({
      model: "claude-sonnet-4-6",
      activities: [
        usageActivity({ usedTokens: 1, lastInputTokens: 60_000, lastOutputTokens: 4_000 }, "a"),
        usageActivity({ usedTokens: 2, lastInputTokens: 40_000, lastOutputTokens: 6_000 }, "b"),
      ],
    });

    expect(summary).not.toBeNull();
    expect(summary?.totalTokens).toBe(110_000);
    // 100k input * $3/M + 10k output * $15/M = 0.30 + 0.15
    expect(summary?.costUsd).toBeCloseTo(0.45, 10);
    expect(summary?.byModel).toHaveLength(1);
    expect(summary?.byModel[0]).toMatchObject({
      model: "claude-sonnet-4-6",
      inputTokens: 100_000,
      cachedInputTokens: 0,
      outputTokens: 10_000,
      reasoningOutputTokens: 0,
      totalTokens: 110_000,
    });
  });

  it("prefers the provider-reported lastUsedTokens total when present", () => {
    const summary = deriveThreadUsageSummary({
      model: "claude-sonnet-4-6",
      activities: [
        usageActivity({
          usedTokens: 1,
          lastUsedTokens: 150_000,
          lastInputTokens: 100_000,
          lastOutputTokens: 10_000,
        }),
      ],
    });
    expect(summary?.totalTokens).toBe(150_000);
  });

  it("ignores activities that are not context-window updates", () => {
    const summary = deriveThreadUsageSummary({
      model: "claude-sonnet-4-6",
      activities: [
        {
          ...usageActivity({ lastInputTokens: 1_000_000, lastOutputTokens: 0 }),
          kind: "tool.updated",
        },
        usageActivity({ lastInputTokens: 1_000_000, lastOutputTokens: 0 }),
      ],
    });
    expect(summary?.totalTokens).toBe(1_000_000);
  });

  it("hides (returns null) when the model has no list pricing", () => {
    expect(
      deriveThreadUsageSummary({
        model: "some-unpriced-model",
        activities: [usageActivity({ lastInputTokens: 10, lastOutputTokens: 10 })],
      }),
    ).toBeNull();
  });

  it("hides when there is no model or no usage", () => {
    expect(
      deriveThreadUsageSummary({
        model: undefined,
        activities: [usageActivity({ lastInputTokens: 10, lastOutputTokens: 10 })],
      }),
    ).toBeNull();
    expect(deriveThreadUsageSummary({ model: "claude-sonnet-4-6", activities: [] })).toBeNull();
    expect(
      deriveThreadUsageSummary({ model: "claude-sonnet-4-6", activities: undefined }),
    ).toBeNull();
  });

  it("hides when the input/output breakdown is incomplete", () => {
    expect(
      deriveThreadUsageSummary({
        model: "claude-sonnet-4-6",
        activities: [usageActivity({ usedTokens: 500, lastUsedTokens: 500 })],
      }),
    ).toBeNull();
  });

  it("hides when an activity reports a total without its input/output pair", () => {
    expect(
      deriveThreadUsageSummary({
        model: "claude-sonnet-4-6",
        activities: [
          usageActivity({ lastInputTokens: 100_000, lastOutputTokens: 10_000 }, "a"),
          usageActivity({ lastUsedTokens: 50_000 }, "b"),
        ],
      }),
    ).toBeNull();
  });

  it("hides when an activity reports only one of the input/output pair", () => {
    expect(
      deriveThreadUsageSummary({
        model: "claude-sonnet-4-6",
        activities: [
          usageActivity({ lastInputTokens: 100_000, lastOutputTokens: 10_000 }, "a"),
          usageActivity({ lastInputTokens: 20_000 }, "b"),
        ],
      }),
    ).toBeNull();
  });
});

describe("formatThreadCostUsd", () => {
  it("formats costs with two decimals and a floor label", () => {
    expect(formatThreadCostUsd(1.4)).toBe("~$1.40");
    expect(formatThreadCostUsd(0)).toBe("~$0.00");
    expect(formatThreadCostUsd(0.004)).toBe("<$0.01");
  });
});
