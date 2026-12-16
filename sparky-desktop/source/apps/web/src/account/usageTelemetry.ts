import type { OrchestrationThread } from "@sparky/contracts";

import { recordPluginAnalyticsEvent } from "../components/plugins/pluginApi";
import { recordAccountUsageEvent } from "./accountApi";
import { recordModelAnalyticsEvent } from "./modelAnalytics";
import { hasModelApiPricing } from "./modelApiPricing";
import { readUsageRequest, uniqueUsageActivities } from "./requestUsage";

type NumericUsage = {
  readonly inputTokens?: unknown;
  readonly cachedInputTokens?: unknown;
  readonly outputTokens?: unknown;
  readonly reasoningOutputTokens?: unknown;
  readonly lastInputTokens?: unknown;
  readonly lastCachedInputTokens?: unknown;
  readonly lastOutputTokens?: unknown;
  readonly lastReasoningOutputTokens?: unknown;
  readonly lastUsedTokens?: unknown;
  readonly toolUses?: unknown;
  readonly totalCostUsd?: unknown;
};

function numeric(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function usageForTurn(updates: ReadonlyArray<ThreadActivity>) {
  const reports = updates.map(readUsageRequest);
  const models = new Set(reports.map((receipt) => receipt?.reportedModel));
  const model = reports[0]?.reportedModel?.split("/").at(-1)?.toLowerCase();
  // No user-defined route, diagnostic text or prompt should be forwarded to analytics.
  const analyticsModel =
    models.has(undefined) || !model
      ? "unverified"
      : models.size > 1
        ? "multiple-models"
        : hasModelApiPricing(model)
          ? model
          : "other-model";
  let estimatedUsd: number | undefined = reports.length > 0 ? 0 : undefined;
  let totalCostUsd: number | undefined;
  let totalTokens = 0;
  const rows: NumericUsage[] = [];
  for (const [index, activity] of updates.entries()) {
    const report = reports[index];
    estimatedUsd =
      estimatedUsd === undefined || report?.costUsd === undefined
        ? undefined
        : estimatedUsd + report.costUsd;
    if (typeof activity.payload !== "object" || activity.payload === null) continue;
    const row = activity.payload as NumericUsage;
    rows.push(row);
    // Claude's total is restated on every result. Only the last one is the end balance.
    totalCostUsd = numeric(row.totalCostUsd) ?? totalCostUsd;
    totalTokens +=
      report?.totalTokens ??
      numeric(row.lastUsedTokens) ??
      (numeric(row.lastInputTokens) ?? numeric(row.inputTokens) ?? 0) +
        (numeric(row.lastOutputTokens) ?? numeric(row.outputTokens) ?? 0) +
        (numeric(row.lastReasoningOutputTokens) ?? numeric(row.reasoningOutputTokens) ?? 0);
  }

  const sum = (key: keyof NumericUsage, alternate: keyof NumericUsage) => {
    let total: number | undefined;
    for (const row of rows) {
      const value = numeric(row[key]) ?? numeric(row[alternate]);
      if (value !== undefined) total = (total ?? 0) + value;
    }
    return total;
  };

  return {
    model: analyticsModel,
    lastInputTokens: sum("lastInputTokens", "inputTokens"),
    lastCachedInputTokens: sum("lastCachedInputTokens", "cachedInputTokens"),
    lastOutputTokens: sum("lastOutputTokens", "outputTokens"),
    lastReasoningOutputTokens: sum("lastReasoningOutputTokens", "reasoningOutputTokens"),
    lastUsedTokens: totalTokens,
    toolUses: numeric(rows.at(-1)?.toolUses),
    totalCostUsd,
    estimatedUsd,
  };
}

type ThreadActivity = OrchestrationThread["activities"][number];

function runningCostUsdOf(activity: ThreadActivity): number | undefined {
  if (activity.kind !== "context-window.updated") return undefined;
  if (typeof activity.payload !== "object" || activity.payload === null) return undefined;
  return numeric((activity.payload as NumericUsage).totalCostUsd);
}

/**
 * Claude Code's `total_cost_usd` is a running total for the whole stream-json session:
 * every `result` frame restates it, so summing turns over-counts. A turn's cost is the
 * increase since the latest earlier turn in this thread that reported a total. The first
 * reported turn, or one where the total went backwards (a restarted process), keeps its value.
 */
export function turnCostFromRunningTotal(
  activities: ReadonlyArray<ThreadActivity>,
  turnId: string,
  runningTotalUsd: number | undefined,
): number | undefined {
  if (runningTotalUsd === undefined) return undefined;
  let turnIndex = -1;
  for (let index = activities.length - 1; index >= 0; index -= 1) {
    const activity = activities[index]!;
    if (activity.turnId === turnId && runningCostUsdOf(activity) !== undefined) {
      turnIndex = index;
      break;
    }
  }
  if (turnIndex < 0) return runningTotalUsd;
  for (let index = turnIndex - 1; index >= 0; index -= 1) {
    const activity = activities[index]!;
    if (activity.turnId === turnId) continue;
    const earlierTotal = runningCostUsdOf(activity);
    if (earlierTotal === undefined) continue;
    return runningTotalUsd >= earlierTotal ? runningTotalUsd - earlierTotal : runningTotalUsd;
  }
  return runningTotalUsd;
}

/**
 * Records one idempotent usage row after a provider turn settles. Prompts,
 * responses, and tool payloads are deliberately excluded; only operational
 * usage metadata is sent to authenticated analytics endpoints.
 */
export async function recordCompletedTurnUsage(input: {
  readonly environmentId: string;
  readonly thread: OrchestrationThread;
}): Promise<boolean> {
  const turn = input.thread.latestTurn;
  if (turn === null || turn.state === "running") return false;

  const threadId = String(input.thread.id);
  const turnId = String(turn.turnId);
  const activities = uniqueUsageActivities(input.thread.activities);
  const updates = activities.filter((activity) => activity.turnId === turnId);
  const usage = usageForTurn(updates);
  const totalTokens = usage.lastUsedTokens;
  const providerInstanceId = String(input.thread.modelSelection.instanceId);
  const model = usage.model;

  const event = {
    eventId: `turn:${threadId}:${turnId}`,
    environmentId: input.environmentId,
    threadId,
    turnId,
    provider: providerInstanceId,
    providerInstanceId,
    model,
    inputTokens: numeric(usage.lastInputTokens),
    cachedInputTokens: numeric(usage.lastCachedInputTokens),
    outputTokens: numeric(usage.lastOutputTokens),
    reasoningOutputTokens: numeric(usage.lastReasoningOutputTokens),
    totalTokens,
    toolUses: numeric(usage.toolUses),
    // Providers that report their own cost (Claude Code) win over the list-price estimate.
    // Claude reports a running session total, so this is the increase for this turn.
    costUsd: turnCostFromRunningTotal(activities, turnId, usage.totalCostUsd),
    occurredAt: turn.completedAt ?? input.thread.updatedAt,
  };
  // Keep list estimates local. Never substitute them for a provider-reported charge.
  const localCost = event.costUsd ?? usage.estimatedUsd;
  recordModelAnalyticsEvent({
    ...event,
    costUsd: localCost,
    priceUnavailable: localCost === undefined,
  });

  const analyticsEvents = [
    recordPluginAnalyticsEvent({
      type: "prompt",
      eventId: `prompt:${threadId}:${turnId}`,
    }),
    recordPluginAnalyticsEvent({
      type: "model_call",
      eventId: `model-call:${threadId}:${turnId}`,
      model,
      provider: providerInstanceId,
    }),
    recordPluginAnalyticsEvent({
      type: "agent_call",
      eventId: `agent-call:${threadId}:${turnId}`,
      model,
      provider: providerInstanceId,
    }),
    ...Array.from({ length: Math.max(1, updates.length) }, (_, index) =>
      recordPluginAnalyticsEvent({
        type: "model_request",
        eventId: `model-request:${threadId}:${turnId}:${index}`,
        model,
        provider: providerInstanceId,
      }),
    ),
  ];
  void Promise.allSettled(analyticsEvents);

  return recordAccountUsageEvent(event);
}
