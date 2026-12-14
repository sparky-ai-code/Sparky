import type { OrchestrationThreadActivity } from "@sparky/contracts";

import { readUsageRequest, uniqueUsageActivities, type UsageRequest } from "~/account/requestUsage";

type UsageTotals = Pick<
  UsageRequest,
  | "inputTokens"
  | "cachedInputTokens"
  | "cacheReported"
  | "freshInputTokens"
  | "outputTokens"
  | "reasoningOutputTokens"
  | "totalTokens"
  | "costUsd"
>;

export type ThreadUsageModelBreakdown = UsageTotals & {
  readonly model: string;
};

export type ThreadUsageSummary = {
  readonly totalTokens: number;
  readonly costUsd: number | undefined;
  readonly byModel: ReadonlyArray<ThreadUsageModelBreakdown>;
  readonly requests: ReadonlyArray<UsageRequest>;
};

function addKnown(left: number | undefined, right: number | undefined) {
  return left === undefined || right === undefined ? undefined : left + right;
}

/**
 * Keep historical costs immutable even if the user changes models or the price
 * list changes later. Never present a partial sum as a complete thread cost.
 */
export function deriveThreadUsageSummary(input: {
  readonly activities: ReadonlyArray<OrchestrationThreadActivity> | undefined;
}): ThreadUsageSummary | null {
  const requests: UsageRequest[] = [];
  const byModel = new Map<string | undefined, ThreadUsageModelBreakdown>();
  let totalTokens = 0;
  let costUsd: number | undefined = 0;
  for (const activity of uniqueUsageActivities(input.activities ?? [])) {
    const request = readUsageRequest(activity);
    if (request === undefined) continue;
    if (request === null) return null;
    requests.push(request);
    totalTokens += request.totalTokens;
    costUsd = addKnown(costUsd, request.costUsd);
    if (
      !Number.isSafeInteger(totalTokens) ||
      (costUsd !== undefined && !Number.isFinite(costUsd))
    ) {
      return null;
    }
    const prior = byModel.get(request.reportedModel);
    byModel.set(request.reportedModel, {
      model: request.reportedModel ?? "Unverified",
      inputTokens: request.inputTokens + (prior?.inputTokens ?? 0),
      cachedInputTokens: request.cachedInputTokens + (prior?.cachedInputTokens ?? 0),
      cacheReported: request.cacheReported && (prior?.cacheReported ?? true),
      freshInputTokens: addKnown(prior ? prior.freshInputTokens : 0, request.freshInputTokens),
      outputTokens: request.outputTokens + (prior?.outputTokens ?? 0),
      reasoningOutputTokens: request.reasoningOutputTokens + (prior?.reasoningOutputTokens ?? 0),
      totalTokens: request.totalTokens + (prior?.totalTokens ?? 0),
      costUsd: addKnown(prior ? prior.costUsd : 0, request.costUsd),
    });
  }
  return requests.length
    ? { totalTokens, costUsd, byModel: [...byModel.values()], requests }
    : null;
}

/** Compact USD label: "~$1.40", or "<$0.01" for very small non-zero costs. */
export function formatThreadCostUsd(costUsd: number | undefined): string {
  if (costUsd === undefined) return "Not priced";
  if (costUsd > 0 && costUsd < 0.01) return "<$0.01";
  return `~$${costUsd.toFixed(2)}`;
}
