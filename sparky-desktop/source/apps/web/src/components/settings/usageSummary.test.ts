import { describe, expect, it } from "vite-plus/test";
import type { LocalModelUsageEvent } from "../../account/modelAnalytics";
import { summarizeUsageEvents } from "./usageSummary";

function event(
  occurredAt: string,
  patch: Partial<LocalModelUsageEvent> = {},
): LocalModelUsageEvent {
  return { provider: "local", model: "assistant", occurredAt, ...patch };
}

describe("summarizeUsageEvents", () => {
  it("keeps cutoff inclusion, day order and model order while tallying once", () => {
    const events = [
      event("2026-12-16T06:00:00.000Z", { totalTokens: 20 }),
      event("2026-12-15T10:00:00.000Z", { totalTokens: 3, costUsd: 0 }),
      event("2026-12-15T05:00:00.000Z", { model: "reviewer", totalTokens: 100, costUsd: 1.5 }),
      event("2026-12-13T12:00:00.000Z", { totalTokens: 400, costUsd: 20 }),
      event("2026-12-18Tbad", { totalTokens: 500 }),
    ];
    expect(summarizeUsageEvents(events, "2026-12-15")).toEqual({
      usageRows: [
        { date: "2026-12-15", turns: 2, tokens: 103, costUsd: 1.5, costEvents: 2 },
        { date: "2026-12-16", turns: 1, tokens: 20, costUsd: 0, costEvents: 0 },
      ],
      totals: { turns: 3, tokens: 123, cost: 1.5, costEvents: 2 },
      modelRows: [
        { provider: "local", model: "assistant", turns: 2, tokens: 23, costUsd: 0, costEvents: 1 },
        {
          provider: "local",
          model: "reviewer",
          turns: 1,
          tokens: 100,
          costUsd: 1.5,
          costEvents: 1,
        },
      ],
    });
  });

  it("keeps parseable legacy dates in totals but not in daily rows", () => {
    const events = [event("Tue, 15 Dec 2026 14:00:00 GMT", { totalTokens: 5, costUsd: 2 })];
    const summary = summarizeUsageEvents(events, "2026-12-15");
    expect(summary.usageRows).toEqual([]);
    expect(summary.totals).toEqual({ turns: 1, tokens: 5, cost: 2, costEvents: 1 });
    expect(summary.modelRows[0]?.turns).toBe(1);
  });

  it("preserves stable tied model order and distinguishes estimate presence from amount", () => {
    const events = [
      event("2026-12-16T02:00:00.000Z", { model: "b", totalTokens: Number.POSITIVE_INFINITY }),
      event("2026-12-16T02:00:00.000Z", { model: "a", totalTokens: -2, costUsd: 0 }),
    ];
    const summary = summarizeUsageEvents(events, "2026-12-15");
    expect(summary.modelRows.map((row) => [row.model, row.costEvents])).toEqual([
      ["b", 0],
      ["a", 1],
    ]);
    expect(summary.totals).toEqual({ turns: 2, tokens: 0, cost: 0, costEvents: 1 });
    expect(summarizeUsageEvents(events, "2026-12-17")).toEqual({
      usageRows: [],
      totals: { turns: 0, tokens: 0, cost: 0, costEvents: 0 },
      modelRows: [],
    });
  });
});
