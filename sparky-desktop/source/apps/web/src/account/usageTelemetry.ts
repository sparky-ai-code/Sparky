import type { OrchestrationThread } from "@sparky/contracts";

import { recordPluginAnalyticsEvent } from "../components/plugins/pluginApi";
import { recordAccountUsageEvent } from "./accountApi";
import { recordModelAnalyticsEvent } from "./modelAnalytics";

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

function usageForTurn(thread: OrchestrationThread, turnId: string): NumericUsage {
  const updates = thread.activities.filter(
    (candidate) => candidate.turnId === turnId && candidate.kind === "context-window.updated",
  );
  if (updates.length === 0) return {};

  const sum = (key: keyof NumericUsage, alternate?: keyof NumericUsage) => {
    let total = 0;
    let found = false;
    for (const activity of updates) {
      if (typeof activity.payload !== "object" || activity.payload === null) continue;
      const payload = activity.payload as NumericUsage;
      const value = numeric(payload[key]) ?? (alternate ? numeric(payload[alternate]) : undefined);
      if (value !== undefined) {
        total += value;
        found = true;
      }
    }
    return found ? total : undefined;
  };

  const latestPayload = updates[updates.length - 1]?.payload;
  const latestToolUses =
    typeof latestPayload === "object" && latestPayload !== null
      ? numeric((latestPayload as NumericUsage).toolUses)
      : undefined;

  return {
    lastInputTokens: sum("lastInputTokens", "inputTokens"),
    lastCachedInputTokens: sum("lastCachedInputTokens", "cachedInputTokens"),
    lastOutputTokens: sum("lastOutputTokens", "outputTokens"),
    lastReasoningOutputTokens: sum("lastReasoningOutputTokens", "reasoningOutputTokens"),
    lastUsedTokens:
      sum("lastUsedTokens") ??
      (sum("lastInputTokens", "inputTokens") ?? 0) +
        (sum("lastCachedInputTokens", "cachedInputTokens") ?? 0) +
        (sum("lastOutputTokens", "outputTokens") ?? 0) +
        (sum("lastReasoningOutputTokens", "reasoningOutputTokens") ?? 0),
    toolUses: latestToolUses,
    totalCostUsd: sum("totalCostUsd"),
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

function modelRequestCountForTurn(thread: OrchestrationThread, turnId: string): number {
  // Each context-window update is emitted by the provider request loop. Counting
  // those events captures multi-request tool/reasoning turns instead of assuming
  // one model request per submitted prompt. A settled provider turn still implies
  // at least one request even when an older harness omitted the activity event.
  return Math.max(
    1,
    thread.activities.filter(
      (candidate) => candidate.turnId === turnId && candidate.kind === "context-window.updated",
    ).length,
  );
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
  const usage = usageForTurn(input.thread, turnId);
  const totalTokens =
    numeric(usage.lastUsedTokens) ??
    (numeric(usage.lastInputTokens) ?? 0) +
      (numeric(usage.lastCachedInputTokens) ?? 0) +
      (numeric(usage.lastOutputTokens) ?? 0) +
      (numeric(usage.lastReasoningOutputTokens) ?? 0);
  const providerInstanceId = String(input.thread.modelSelection.instanceId);
  const model = input.thread.modelSelection.model;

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
    costUsd: turnCostFromRunningTotal(input.thread.activities, turnId, numeric(usage.totalCostUsd)),
    occurredAt: turn.completedAt ?? input.thread.updatedAt,
  };
  recordModelAnalyticsEvent(event);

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
    ...Array.from({ length: modelRequestCountForTurn(input.thread, turnId) }, (_, index) =>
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
