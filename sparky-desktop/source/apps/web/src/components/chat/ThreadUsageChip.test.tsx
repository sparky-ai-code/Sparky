import type { OrchestrationThreadActivity } from "@sparky/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vite-plus/test";

import { ThreadUsageChip, ThreadUsageDetails } from "./ThreadUsageChip";
import { deriveThreadUsageSummary } from "./threadUsage.logic";

const activity = (payload: object, id = "a") =>
  ({ id, kind: "context-window.updated", payload }) as OrchestrationThreadActivity;

it("renders a route without provider proof as unverified and not zero dollars", () => {
  const activities = [
    activity({
      requestedModel: "google/gemini-pro",
      requestedEffort: "high",
      routedModel: "gemini/gemini-pro",
      lastInputTokens: 80,
      lastOutputTokens: 20,
      prompt: "Do not display me",
    }),
  ];
  const summary = deriveThreadUsageSummary({ activities });
  expect(summary).not.toBeNull();
  const markup = renderToStaticMarkup(<ThreadUsageDetails summary={summary!} />);
  expect(markup).toContain("Requested: google/gemini-pro");
  expect(markup).toContain("high effort");
  expect(markup).toContain("Route: gemini/gemini-pro");
  expect(markup).toContain("Provider: Unverified");
  expect(markup).toContain("Not priced");
  expect(markup).toContain("Not reported");
  expect(markup).not.toContain("Fresh input");
  expect(markup).not.toContain("$0.00");
  expect(markup).not.toContain("Do not display me");
});

it("keeps the visible thread price fixed when only the model picker changes", () => {
  const model = "claude-sonnet-4-6";
  const activities = [
    activity({
      reportedModel: model,
      lastInputTokens: 100_000,
      lastOutputTokens: 0,
      apiPrice: { model, schedule: "sparky-list-v1", freshInputTokens: 100_000, estimatedUsd: 0.3 },
    }),
  ];
  for (const picker of ["gpt-6-sol", "gpt-6-astra", undefined]) {
    const markup = renderToStaticMarkup(<ThreadUsageChip activities={activities} model={picker} />);
    expect(markup).toContain("~$0.30");
  }
});
