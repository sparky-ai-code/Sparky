import type { OrchestrationThreadActivity } from "@sparky/contracts";

import { estimateModelApiCostUsd, hasModelApiPricing } from "~/account/modelApiPricing";

export type ThreadUsageModelBreakdown = {
  readonly model: string;
  readonly inputTokens: number;
  readonly cachedInputTokens: number;
  readonly outputTokens: number;
  readonly reasoningOutputTokens: number;
  readonly totalTokens: number;
  readonly costUsd: number;
};

export type ThreadUsageSummary = {
  readonly totalTokens: number;
  readonly costUsd: number;
  readonly byModel: ReadonlyArray<ThreadUsageModelBreakdown>;
};

function readCount(payload: Record<string, unknown>, key: string): number | undefined {
  const value = payload[key];
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function sumOptional(current: number | undefined, next: number | undefined): number | undefined {
  if (next === undefined) return current;
  return (current ?? 0) + next;
}

/**
 * Aggregates per-request `last*` usage from `context-window.updated` activities
 * (the same per-request deltas the account telemetry sums per turn) into thread
 * totals. Returns null when there is no usage, when the model has no list
 * pricing, or when the input/output breakdown is incomplete, so the chip can
 * hide instead of showing a partial or guessed cost.
 *
 * Activities carry no model id, so all usage is attributed to `model`, the
 * thread's current model selection. A mid-thread model switch is therefore
 * priced at the current model's rates.
 */
export function deriveThreadUsageSummary(input: {
  readonly activities: ReadonlyArray<OrchestrationThreadActivity> | undefined;
  readonly model: string | undefined;
}): ThreadUsageSummary | null {
  const { activities, model } = input;
  if (!model || !activities || !hasModelApiPricing(model)) return null;

  let inputTokens: number | undefined;
  let cachedInputTokens: number | undefined;
  let outputTokens: number | undefined;
  let reasoningOutputTokens: number | undefined;
  let usedTotal: number | undefined;

  for (const activity of activities) {
    if (activity.kind !== "context-window.updated") continue;
    const payload = activity.payload;
    if (typeof payload !== "object" || payload === null) continue;
    const record = payload as Record<string, unknown>;
    const activityInput = readCount(record, "lastInputTokens");
    const activityOutput = readCount(record, "lastOutputTokens");
    const activityUsed = readCount(record, "lastUsedTokens");
    // Reject before accumulating: a partial pair cannot be priced, and a
    // total without its input breakdown would add tokens that carry no cost.
    if ((activityInput === undefined) !== (activityOutput === undefined)) return null;
    if (activityUsed !== undefined && activityInput === undefined) return null;
    inputTokens = sumOptional(inputTokens, activityInput);
    cachedInputTokens = sumOptional(cachedInputTokens, readCount(record, "lastCachedInputTokens"));
    outputTokens = sumOptional(outputTokens, activityOutput);
    reasoningOutputTokens = sumOptional(
      reasoningOutputTokens,
      readCount(record, "lastReasoningOutputTokens"),
    );
    usedTotal = sumOptional(usedTotal, activityUsed);
  }

  if (inputTokens === undefined || outputTokens === undefined) return null;

  const breakdown = {
    inputTokens,
    cachedInputTokens: cachedInputTokens ?? 0,
    outputTokens,
    reasoningOutputTokens: reasoningOutputTokens ?? 0,
  };
  const costUsd = estimateModelApiCostUsd(model, breakdown);
  if (costUsd === undefined) return null;

  const totalTokens =
    usedTotal ??
    breakdown.inputTokens +
      breakdown.cachedInputTokens +
      breakdown.outputTokens +
      breakdown.reasoningOutputTokens;

  return {
    totalTokens,
    costUsd,
    byModel: [{ model, ...breakdown, totalTokens, costUsd }],
  };
}

/** Compact USD label: "~$1.40", or "<$0.01" for very small non-zero costs. */
export function formatThreadCostUsd(costUsd: number): string {
  if (costUsd > 0 && costUsd < 0.01) return "<$0.01";
  return `~$${costUsd.toFixed(2)}`;
}
