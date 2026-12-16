import type { ThreadTokenUsageSnapshot } from "@sparky/contracts";

type UsageTokens = {
  readonly inputTokens?: number | undefined;
  readonly cachedInputTokens?: number | undefined;
  readonly outputTokens?: number | undefined;
  readonly reasoningOutputTokens?: number | undefined;
};

type ModelApiPricing = {
  readonly inputUsdPerMillion: number;
  readonly cachedInputUsdPerMillion: number;
  readonly outputUsdPerMillion: number;
  readonly cachedInputIncludedInInput: boolean;
};

const MODEL_API_PRICING: Readonly<Record<string, ModelApiPricing>> = {
  // OpenAI API list prices: https://developers.openai.com/api/docs/pricing
  "gpt-6-astra": {
    inputUsdPerMillion: 10,
    cachedInputUsdPerMillion: 1,
    outputUsdPerMillion: 50,
    cachedInputIncludedInInput: true,
  },
  "gpt-6.1-sol": {
    inputUsdPerMillion: 2,
    cachedInputUsdPerMillion: 0.1,
    outputUsdPerMillion: 10,
    cachedInputIncludedInInput: true,
  },
  "gpt-6.1-terra": {
    inputUsdPerMillion: 1,
    cachedInputUsdPerMillion: 0.05,
    outputUsdPerMillion: 5,
    cachedInputIncludedInInput: true,
  },
  "gpt-6-sol": {
    inputUsdPerMillion: 2,
    cachedInputUsdPerMillion: 0.2,
    outputUsdPerMillion: 10,
    cachedInputIncludedInInput: true,
  },
  "gpt-6-luna": {
    inputUsdPerMillion: 0.1,
    cachedInputUsdPerMillion: 0.01,
    outputUsdPerMillion: 0.5,
    cachedInputIncludedInInput: true,
  },
  "gpt-5.6-sol": {
    inputUsdPerMillion: 4,
    cachedInputUsdPerMillion: 0.4,
    outputUsdPerMillion: 20,
    cachedInputIncludedInInput: true,
  },
  "gpt-5.6-terra": {
    inputUsdPerMillion: 2,
    cachedInputUsdPerMillion: 0.2,
    outputUsdPerMillion: 12,
    cachedInputIncludedInInput: true,
  },
  "gpt-5.6-luna": {
    inputUsdPerMillion: 0.2,
    cachedInputUsdPerMillion: 0.02,
    outputUsdPerMillion: 1.2,
    cachedInputIncludedInInput: true,
  },
  // Anthropic API list prices: https://platform.claude.com/docs/en/about-claude/pricing
  "claude-sonnet-4-6": {
    inputUsdPerMillion: 3,
    cachedInputUsdPerMillion: 0.3,
    outputUsdPerMillion: 15,
    cachedInputIncludedInInput: false,
  },
  "claude-opus-4-6": {
    inputUsdPerMillion: 5,
    cachedInputUsdPerMillion: 0.5,
    outputUsdPerMillion: 25,
    cachedInputIncludedInInput: false,
  },
  "claude-haiku-4-5": {
    inputUsdPerMillion: 1,
    cachedInputUsdPerMillion: 0.1,
    outputUsdPerMillion: 5,
    cachedInputIncludedInInput: false,
  },
};

function resolveModelApiPricing(model: string): ModelApiPricing | undefined {
  const normalizedModel = model.trim().toLowerCase();
  const modelId = normalizedModel.slice(normalizedModel.lastIndexOf("/") + 1);
  return Object.hasOwn(MODEL_API_PRICING, modelId) ? MODEL_API_PRICING[modelId] : undefined;
}

/** True when a list-price API estimate exists for the model (provider prefixes are ignored). */
export function hasModelApiPricing(model: string): boolean {
  return resolveModelApiPricing(model) !== undefined;
}

/** Returns a list-price API estimate only when exact pricing and token breakdown are known. */
export function estimateModelApiCostUsd(model: string, usage: UsageTokens): number | undefined {
  const pricing = resolveModelApiPricing(model);
  const { inputTokens, cachedInputTokens = 0, outputTokens, reasoningOutputTokens = 0 } = usage;
  if (
    !pricing ||
    inputTokens === undefined ||
    outputTokens === undefined ||
    !Number.isSafeInteger(inputTokens) ||
    !Number.isSafeInteger(cachedInputTokens) ||
    !Number.isSafeInteger(outputTokens) ||
    !Number.isSafeInteger(reasoningOutputTokens) ||
    inputTokens < 0 ||
    cachedInputTokens < 0 ||
    (pricing.cachedInputIncludedInInput && cachedInputTokens > inputTokens) ||
    outputTokens < 0 ||
    reasoningOutputTokens < 0
  ) {
    return undefined;
  }

  const billableInputTokens = pricing.cachedInputIncludedInInput
    ? inputTokens - cachedInputTokens
    : inputTokens;
  const billableOutputTokens = outputTokens + reasoningOutputTokens;
  return (
    (billableInputTokens * pricing.inputUsdPerMillion +
      cachedInputTokens * pricing.cachedInputUsdPerMillion +
      billableOutputTokens * pricing.outputUsdPerMillion) /
    1_000_000
  );
}

/** Only model/effort identifiers belong in usage history, never a URL or a free-form error. */
export function usageIdentifier(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const id = value.trim();
  return id.length <= 120 &&
    /^[a-z0-9][a-z0-9._+-]*(?:[ /][a-z0-9][a-z0-9._+-]*)*$/iu.test(id) &&
    !/(?:^|[ /])(?:sk-|gh[pousr]_|github_pat_|bearer )/iu.test(id)
    ? id
    : undefined;
}

/**
 * Freeze the estimate at ingestion. This is a local list price, never a provider charge.
 * Bump the schedule label on a price change; old activity snapshots stay self-contained.
 */
export function snapshotUsagePrice(usage: ThreadTokenUsageSnapshot) {
  const model = usageIdentifier(usage.reportedModel);
  if (!model) return undefined;
  const rate = resolveModelApiPricing(model);
  const inputTokens = usage.lastInputTokens;
  const cachedInputTokens = usage.lastCachedInputTokens ?? 0;
  if (!rate || inputTokens === undefined) return undefined;
  const estimatedUsd = estimateModelApiCostUsd(model, {
    inputTokens,
    cachedInputTokens,
    outputTokens: usage.lastOutputTokens,
    reasoningOutputTokens: usage.lastReasoningOutputTokens,
  });
  if (estimatedUsd === undefined) return undefined;
  return {
    schedule: "sparky-list-v1",
    model,
    freshInputTokens: rate.cachedInputIncludedInInput
      ? inputTokens - cachedInputTokens
      : inputTokens,
    estimatedUsd,
  };
}
