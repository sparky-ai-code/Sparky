import type { OrchestrationThreadActivity } from "@sparky/contracts";
import { usageIdentifier } from "@sparky/shared/modelApiPricing";

/** Event IDs survive a replay. Older activities with no ID must not collapse into one row. */
export function uniqueUsageActivities(activities: ReadonlyArray<OrchestrationThreadActivity>) {
  const seen = new Set<string>();
  return activities.filter((activity) => {
    if (activity.kind !== "context-window.updated") return false;
    if (!activity.id?.trim()) return true;
    if (seen.has(activity.id)) return false;
    seen.add(activity.id);
    return true;
  });
}

function count(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function object(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/**
 * Read a persisted receipt, not the current picker or today's rate table. A route
 * is useful context but is not evidence that a request ran on that model.
 * Skip context-only events; fail closed if a request has an incomplete pair.
 */
export function readUsageRequest(activity: OrchestrationThreadActivity) {
  const data = object(activity.payload);
  if (
    !data ||
    (data.lastInputTokens === undefined &&
      data.lastOutputTokens === undefined &&
      data.lastUsedTokens === undefined)
  )
    return undefined;
  const inputTokens = count(data.lastInputTokens);
  const cachedInputTokens = count(data.lastCachedInputTokens ?? 0);
  const outputTokens = count(data.lastOutputTokens);
  const reasoningOutputTokens = count(data.lastReasoningOutputTokens ?? 0);
  if (
    inputTokens === undefined ||
    outputTokens === undefined ||
    cachedInputTokens === undefined ||
    reasoningOutputTokens === undefined
  )
    return null;

  const reportedModel = usageIdentifier(data.reportedModel);
  const price = object(data.apiPrice);
  const fresh = count(price?.freshInputTokens);
  const validPrice =
    reportedModel !== undefined &&
    price?.model === reportedModel &&
    typeof price.schedule === "string" &&
    /^sparky-list-v[1-9][0-9]*$/u.test(price.schedule) &&
    fresh !== undefined &&
    (fresh === inputTokens || fresh + cachedInputTokens === inputTokens) &&
    typeof price.estimatedUsd === "number" &&
    Number.isFinite(price.estimatedUsd) &&
    price.estimatedUsd >= 0 &&
    (price.estimatedUsd > 0 ||
      inputTokens + cachedInputTokens + outputTokens + reasoningOutputTokens === 0);
  // Without a snapshot the cache may be inside the input counter (OpenAI)
  // or additional to it (Anthropic). Never silently count it twice.
  const freshInputTokens = validPrice ? fresh : cachedInputTokens === 0 ? inputTokens : undefined;
  const totalTokens =
    data.lastUsedTokens !== undefined
      ? count(data.lastUsedTokens)
      : freshInputTokens === undefined
        ? undefined
        : count(freshInputTokens + cachedInputTokens + outputTokens + reasoningOutputTokens);
  if (totalTokens === undefined) return null;
  return {
    activityId: activity.id,
    requestedModel: usageIdentifier(data.requestedModel),
    requestedEffort: usageIdentifier(data.requestedEffort),
    routedModel: usageIdentifier(data.routedModel),
    reportedModel,
    schedule: validPrice ? String(price.schedule) : undefined,
    costUsd: validPrice ? Number(price.estimatedUsd) : undefined,
    inputTokens,
    cachedInputTokens,
    cacheReported: data.lastCachedInputTokens !== undefined,
    freshInputTokens,
    outputTokens,
    reasoningOutputTokens,
    totalTokens,
  };
}

export type UsageRequest = NonNullable<ReturnType<typeof readUsageRequest>>;
