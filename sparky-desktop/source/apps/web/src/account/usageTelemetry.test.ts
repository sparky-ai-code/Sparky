import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { OrchestrationThread } from "@sparky/contracts";

const mocks = vi.hoisted(() => ({
  recordPluginAnalyticsEvent: vi.fn(async (_event: { readonly type: string }) => true),
  recordAccountUsageEvent: vi.fn(async () => true),
}));

vi.mock("../components/plugins/pluginApi", () => ({
  recordPluginAnalyticsEvent: mocks.recordPluginAnalyticsEvent,
}));
vi.mock("./accountApi", () => ({ recordAccountUsageEvent: mocks.recordAccountUsageEvent }));

import { recordCompletedTurnUsage } from "./usageTelemetry";
import { readLocalModelAnalyticsEvents } from "./modelAnalytics";

const savedUsage = new Map<string, string>();
const localStorageStub = {
  getItem: (key: string) => savedUsage.get(key) ?? null,
  setItem: (key: string, value: string) => savedUsage.set(key, value),
};

beforeEach(() => {
  savedUsage.clear();
  mocks.recordPluginAnalyticsEvent.mockClear();
  mocks.recordAccountUsageEvent.mockClear();
  vi.stubGlobal("window", { localStorage: localStorageStub });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("completed-turn usage telemetry", () => {
  it("aggregates token usage across every model request in a turn", async () => {
    const thread = {
      id: "thread-1",
      latestTurn: { turnId: "turn-1", state: "completed", completedAt: "2026-02-01T12:00:00.000Z" },
      modelSelection: { instanceId: "openai", model: "gpt-5.6-sol" },
      updatedAt: "2026-02-01T12:00:00.000Z",
      activities: [
        {
          turnId: "turn-1",
          kind: "context-window.updated",
          payload: {
            lastUsedTokens: 130,
            lastInputTokens: 100,
            lastCachedInputTokens: 20,
            lastOutputTokens: 10,
          },
        },
        {
          turnId: "turn-1",
          kind: "context-window.updated",
          payload: {
            lastUsedTokens: 280,
            lastInputTokens: 200,
            lastCachedInputTokens: 50,
            lastOutputTokens: 30,
          },
        },
        {
          turnId: "turn-other",
          kind: "context-window.updated",
          payload: { lastUsedTokens: 10_000, lastInputTokens: 10_000 },
        },
      ],
    } as unknown as OrchestrationThread;

    await expect(
      recordCompletedTurnUsage({ environmentId: "environment-1", thread }),
    ).resolves.toBe(true);

    expect(readLocalModelAnalyticsEvents()).toEqual([
      expect.objectContaining({
        inputTokens: 300,
        cachedInputTokens: 70,
        outputTokens: 40,
        totalTokens: 410,
      }),
    ]);
    expect(mocks.recordAccountUsageEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        inputTokens: 300,
        cachedInputTokens: 70,
        outputTokens: 40,
        totalTokens: 410,
      }),
    );
    expect(
      mocks.recordPluginAnalyticsEvent.mock.calls.filter(
        ([event]) => event.type === "model_request",
      ),
    ).toHaveLength(2);
  });

  it("keeps a provider-reported cost instead of estimating it from a price list", async () => {
    const thread = {
      id: "thread-2",
      latestTurn: { turnId: "turn-2", state: "completed", completedAt: "2026-02-02T12:00:00.000Z" },
      modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-5-5" },
      updatedAt: "2026-02-02T12:00:00.000Z",
      activities: [
        {
          turnId: "turn-2",
          kind: "context-window.updated",
          payload: {
            usedTokens: 600,
            lastUsedTokens: 1000,
            lastInputTokens: 600,
            lastCachedInputTokens: 300,
            lastOutputTokens: 100,
            totalCostUsd: 0.0421,
          },
        },
      ],
    } as unknown as OrchestrationThread;

    await expect(
      recordCompletedTurnUsage({ environmentId: "environment-1", thread }),
    ).resolves.toBe(true);

    expect(mocks.recordAccountUsageEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "claudeAgent",
        totalTokens: 1000,
        costUsd: 0.0421,
      }),
    );
    expect(readLocalModelAnalyticsEvents()).toEqual([
      expect.objectContaining({ provider: "claudeAgent", totalTokens: 1000, costUsd: 0.0421 }),
    ]);
  });

  it("records only the increase in Claude's running session cost for each turn", async () => {
    const claudeActivity = (turnId: string, totalCostUsd: number) => ({
      turnId,
      kind: "context-window.updated",
      payload: { lastUsedTokens: 1000, lastInputTokens: 600, lastOutputTokens: 100, totalCostUsd },
    });
    const thread = {
      id: "thread-3",
      latestTurn: { turnId: "turn-3", state: "completed", completedAt: "2026-02-03T12:00:00.000Z" },
      modelSelection: { instanceId: "claudeAgent", model: "claude-haiku-4-5" },
      updatedAt: "2026-02-03T12:00:00.000Z",
      activities: [
        claudeActivity("turn-1", 0.1),
        claudeActivity("turn-2", 0.25),
        claudeActivity("turn-3", 0.4),
      ],
    } as unknown as OrchestrationThread;

    await recordCompletedTurnUsage({ environmentId: "environment-1", thread });

    const [stored] = readLocalModelAnalyticsEvents();
    expect(stored?.costUsd).toBeCloseTo(0.15);
  });
});

function completedThread(turnId: string, activities: ReadonlyArray<object>) {
  return {
    id: "thread-ledger",
    latestTurn: { turnId, state: "completed", completedAt: "2026-02-04T12:00:00.000Z" },
    modelSelection: { instanceId: "local", model: "gpt-6-astra" },
    updatedAt: "2026-02-04T12:00:00.000Z",
    activities,
  } as unknown as OrchestrationThread;
}

it("deduplicates replayed requests and uses only the last session balance for a completed turn", async () => {
  const charge = (id: string, turnId: string, totalCostUsd: number) => ({
    id,
    turnId,
    kind: "context-window.updated",
    payload: { lastInputTokens: 40, lastOutputTokens: 10, totalCostUsd },
  });
  const first = charge("a", "now", 0.3);
  const thread = completedThread("now", [
    charge("before", "previous", 0.2),
    first,
    charge("b", "now", 0.5),
    { ...first },
  ]);
  await recordCompletedTurnUsage({ environmentId: "local", thread });
  expect(readLocalModelAnalyticsEvents()[0]).toMatchObject({
    inputTokens: 80,
    outputTokens: 20,
    totalTokens: 100,
    costUsd: 0.3,
  });
  expect(
    mocks.recordPluginAnalyticsEvent.mock.calls.filter(([event]) => event.type === "model_request"),
  ).toHaveLength(2);
});

it("keeps mixed-model estimates local and never reports the picker as the executed model", async () => {
  const request = (id: string, model: string, estimatedUsd: number) => ({
    id,
    turnId: "mixed",
    kind: "context-window.updated",
    payload: {
      reportedModel: model,
      lastInputTokens: 100_000,
      lastOutputTokens: 0,
      apiPrice: { model, freshInputTokens: 100_000, schedule: "sparky-list-v1", estimatedUsd },
    },
  });
  const thread = completedThread("mixed", [
    request("first", "claude-sonnet-4-6", 0.3),
    request("second", "gpt-6-luna", 0.01),
  ]);
  await recordCompletedTurnUsage({ environmentId: "local", thread });
  expect(readLocalModelAnalyticsEvents()[0]).toMatchObject({
    model: "multiple-models",
    totalTokens: 200_000,
    costUsd: 0.31,
  });
  expect(mocks.recordAccountUsageEvent).toHaveBeenCalledWith(
    expect.objectContaining({
      model: "multiple-models",
      costUsd: undefined,
    }),
  );
});

it("does not backfill a missing request receipt when reopening known-model usage", async () => {
  const thread = completedThread("no-receipt", [
    {
      id: "missing-price",
      turnId: "no-receipt",
      kind: "context-window.updated",
      payload: { reportedModel: "gpt-6-sol", lastInputTokens: 100_000, lastOutputTokens: 0 },
    },
  ]);
  await recordCompletedTurnUsage({ environmentId: "local", thread });
  const stored = readLocalModelAnalyticsEvents()[0];
  expect(stored?.model).toBe("gpt-6-sol");
  expect(stored?.costUsd).toBeUndefined();
  expect(readLocalModelAnalyticsEvents()[0]?.costUsd).toBeUndefined();
});
