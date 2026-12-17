import type { LocalModelUsageEvent } from "../../account/modelAnalytics";

interface UsageCounts {
  turns: number;
  tokens: number;
  costUsd: number;
  costEvents: number;
}

export type DailyUsage = Readonly<UsageCounts> & { readonly date: string };
type ModelUsage = Readonly<UsageCounts> & { readonly provider: string; readonly model: string };

const ISO_DATE_PREFIX = /^\d{4}-\d{2}-\d{2}$/;

function emptyCounts(): UsageCounts {
  return { turns: 0, tokens: 0, costUsd: 0, costEvents: 0 };
}

function numberOrZero(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

function addUsage(counts: UsageCounts, tokens: number, costUsd: number, costEvent: number): void {
  counts.turns += 1;
  counts.tokens += tokens;
  counts.costUsd += costUsd;
  counts.costEvents += costEvent;
}

export function summarizeUsageEvents(
  events: ReadonlyArray<LocalModelUsageEvent>,
  cutoffDate: string,
): {
  usageRows: ReadonlyArray<DailyUsage>;
  totals: { turns: number; tokens: number; cost: number; costEvents: number };
  modelRows: ReadonlyArray<ModelUsage>;
} {
  const totals = emptyCounts();
  const totalsByDate = new Map<string, UsageCounts & { date: string }>();
  const totalsByModel = new Map<string, UsageCounts & { provider: string; model: string }>();

  for (const event of events) {
    const date = event.occurredAt.slice(0, 10);
    if (date < cutoffDate || !Number.isFinite(Date.parse(event.occurredAt))) continue;

    const tokens = numberOrZero(event.totalTokens);
    const costUsd = numberOrZero(event.costUsd);
    const costEvent = event.costUsd === undefined ? 0 : 1;
    addUsage(totals, tokens, costUsd, costEvent);

    // The dashboard total and model table can use any parseable timestamp.
    // The daily chart has always required an ISO-shaped calendar prefix.
    if (ISO_DATE_PREFIX.test(date)) {
      let day = totalsByDate.get(date);
      if (day === undefined) {
        day = { date, ...emptyCounts() };
        totalsByDate.set(date, day);
      }
      addUsage(day, tokens, costUsd, costEvent);
    }

    const { provider, model } = event;
    const modelKey = `${provider}:${model}`;
    let modelUsage = totalsByModel.get(modelKey);
    if (modelUsage === undefined) {
      modelUsage = { provider, model, ...emptyCounts() };
      totalsByModel.set(modelKey, modelUsage);
    }
    addUsage(modelUsage, tokens, costUsd, costEvent);
  }

  return {
    usageRows: [...totalsByDate.values()].sort((a, b) => a.date.localeCompare(b.date)),
    totals: {
      turns: totals.turns,
      tokens: totals.tokens,
      cost: totals.costUsd,
      costEvents: totals.costEvents,
    },
    modelRows: [...totalsByModel.values()].sort((a, b) => b.turns - a.turns || b.tokens - a.tokens),
  };
}
