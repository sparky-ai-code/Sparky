import type { OrchestrationThreadActivity, ThreadTokenUsageSnapshot } from "@sparky/contracts";
import { snapshotUsagePrice } from "@sparky/shared/modelApiPricing";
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

function pricedUsage(
  data: Omit<ThreadTokenUsageSnapshot, "usedTokens"> & { usedTokens?: number },
  id = "activity",
  reportedModel = "claude-sonnet-4-6",
) {
  const usage = { usedTokens: 1, ...data, reportedModel };
  return usageActivity({ ...usage, apiPrice: snapshotUsagePrice(usage) }, id);
}

describe("deriveThreadUsageSummary", () => {
  it("sums per-request usage across activities and prices it", () => {
    const summary = deriveThreadUsageSummary({
      activities: [
        pricedUsage({ usedTokens: 1, lastInputTokens: 60_000, lastOutputTokens: 4_000 }, "a"),
        pricedUsage({ usedTokens: 2, lastInputTokens: 40_000, lastOutputTokens: 6_000 }, "b"),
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
      activities: [
        pricedUsage({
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
      activities: [
        {
          ...pricedUsage({ lastInputTokens: 1_000_000, lastOutputTokens: 0 }),
          kind: "tool.updated",
        },
        pricedUsage({ lastInputTokens: 1_000_000, lastOutputTokens: 0 }),
      ],
    });
    expect(summary?.totalTokens).toBe(1_000_000);
  });

  it("keeps an unpriced provider model visible without inventing a cost", () => {
    const summary = deriveThreadUsageSummary({
      activities: [
        pricedUsage({ lastInputTokens: 10, lastOutputTokens: 10 }, "a", "some-unpriced-model"),
      ],
    });
    expect(summary?.byModel[0]?.model).toBe("some-unpriced-model");
    expect(summary?.totalTokens).toBe(20);
    expect(summary?.costUsd).toBeUndefined();
    expect(formatThreadCostUsd(summary?.costUsd)).toBe("Not priced");
  });

  it("shows legacy counters as unverified and hides the chip only when usage is absent", () => {
    const summary = deriveThreadUsageSummary({
      activities: [usageActivity({ lastInputTokens: 10, lastOutputTokens: 10 })],
    });
    expect(summary?.byModel[0]?.model).toBe("Unverified");
    expect(summary?.costUsd).toBeUndefined();
    expect(deriveThreadUsageSummary({ activities: [] })).toBeNull();
    expect(deriveThreadUsageSummary({ activities: undefined })).toBeNull();
  });

  it("reopens two model receipts at the original 35 cents after changing the picker", () => {
    const history = [
      pricedUsage({ lastInputTokens: 100_000, lastOutputTokens: 0 }, "first"),
      pricedUsage({ lastInputTokens: 50_000, lastOutputTokens: 0 }, "second", "gpt-6.1-terra"),
    ];
    const original = { activities: history, model: "claude-sonnet-4-6" };
    const reopened = { activities: JSON.parse(JSON.stringify(history)), model: "gpt-6-astra" };
    for (const input of [original, reopened]) {
      const summary = deriveThreadUsageSummary(input);
      expect(summary?.costUsd).toBeCloseTo(0.35, 10);
      expect(summary?.byModel.map((row) => row.costUsd)).toEqual([0.3, 0.05]);
      expect(summary?.requests.map((row) => row.schedule)).toEqual([
        "sparky-list-v1",
        "sparky-list-v1",
      ]);
    }
  });

  it("uses the persisted estimate even when historical rates differ from the present catalog", () => {
    const model = "gpt-6.1-terra";
    const activity = usageActivity({
      reportedModel: model,
      lastInputTokens: 50_000,
      lastOutputTokens: 0,
      apiPrice: { model, freshInputTokens: 50_000, schedule: "sparky-list-v1", estimatedUsd: 0.09 },
    });
    expect(deriveThreadUsageSummary({ activities: [activity] })?.costUsd).toBe(0.09);
  });

  it("retains priced rows but withholds the total when a route lacks provider confirmation", () => {
    const summary = deriveThreadUsageSummary({
      activities: [
        pricedUsage({ lastInputTokens: 100_000, lastOutputTokens: 0 }, "known"),
        usageActivity(
          {
            requestedModel: "gpt-6-astra",
            requestedEffort: "high",
            routedModel: "gpt-6-sol",
            lastInputTokens: 10,
            lastOutputTokens: 2,
          },
          "missing",
        ),
      ],
    });
    expect(summary?.totalTokens).toBe(100_012);
    expect(summary?.costUsd).toBeUndefined();
    expect(summary?.byModel[0]?.costUsd).toBe(0.3);
    expect(summary?.requests[1]).toMatchObject({
      requestedModel: "gpt-6-astra",
      requestedEffort: "high",
      routedModel: "gpt-6-sol",
      reportedModel: undefined,
      costUsd: undefined,
    });
    expect(summary?.byModel[1]?.model).toBe("Unverified");
  });

  it("counts each stable activity once and preserves totals from requests with and without explicit counters", () => {
    const first = pricedUsage(
      { lastInputTokens: 60, lastOutputTokens: 10, lastUsedTokens: 100 },
      "a",
    );
    const second = pricedUsage({ lastInputTokens: 50, lastOutputTokens: 10 }, "b");
    const third = pricedUsage({ lastInputTokens: 40, lastOutputTokens: 0 }, "c");
    const summary = deriveThreadUsageSummary({ activities: [first, second, { ...second }, third] });
    expect(summary?.totalTokens).toBe(200);
    expect(summary?.requests).toHaveLength(3);
    expect(summary?.byModel[0]?.inputTokens).toBe(150);
    expect(summary?.costUsd).toBeCloseTo(0.00075, 10);
  });

  it("splits inclusive cached input and additive cache reads without charging twice", () => {
    const summary = deriveThreadUsageSummary({
      activities: [
        pricedUsage(
          { lastInputTokens: 100, lastCachedInputTokens: 80, lastOutputTokens: 10 },
          "a",
          "gpt-6-sol",
        ),
        pricedUsage({ lastInputTokens: 20, lastCachedInputTokens: 80, lastOutputTokens: 10 }, "b"),
      ],
    });
    expect(summary?.totalTokens).toBe(220);
    expect(summary?.byModel.map((row) => row.freshInputTokens)).toEqual([20, 20]);
    expect(summary?.byModel.map((row) => row.cachedInputTokens)).toEqual([80, 80]);
    expect(summary?.costUsd).toBeCloseTo(0.00039, 10);
  });

  it("rejects mismatched model receipts and invalid counters rather than guessing a price", () => {
    const valid = { lastInputTokens: 100, lastOutputTokens: 10, reportedModel: "gpt-6-sol" };
    for (const apiPrice of [
      { model: "gpt-6-astra", schedule: "sparky-list-v1", freshInputTokens: 100, estimatedUsd: 1 },
      { model: "gpt-6-sol", schedule: "sparky-list-v1", freshInputTokens: 100, estimatedUsd: -1 },
      { model: "gpt-6-sol", schedule: "sparky-list-v1", freshInputTokens: 100, estimatedUsd: 0 },
      { model: "gpt-6-sol", schedule: "arbitrary", freshInputTokens: 100, estimatedUsd: 1 },
    ]) {
      const summary = deriveThreadUsageSummary({
        activities: [usageActivity({ ...valid, apiPrice })],
      });
      expect(summary?.totalTokens).toBe(110);
      expect(summary?.costUsd).toBeUndefined();
    }
    for (const lastInputTokens of [-1, 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(
        deriveThreadUsageSummary({ activities: [usageActivity({ ...valid, lastInputTokens })] }),
      ).toBeNull();
    }
  });

  it("hides when the input/output breakdown is incomplete", () => {
    expect(
      deriveThreadUsageSummary({
        activities: [usageActivity({ usedTokens: 500, lastUsedTokens: 500 })],
      }),
    ).toBeNull();
  });

  it("hides when an activity reports a total without its input/output pair", () => {
    expect(
      deriveThreadUsageSummary({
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
