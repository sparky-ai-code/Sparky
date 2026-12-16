import { estimateModelApiCostUsd } from "./modelApiPricing";

export type ModelAnalyticsEvent = {
  readonly eventId: string;
  readonly environmentId: string;
  readonly threadId: string;
  readonly turnId: string;
  readonly provider: string;
  readonly model: string;
  readonly inputTokens?: number | undefined;
  readonly cachedInputTokens?: number | undefined;
  readonly outputTokens?: number | undefined;
  readonly reasoningOutputTokens?: number | undefined;
  readonly totalTokens?: number | undefined;
  readonly toolUses?: number | undefined;
  readonly costUsd?: number | undefined;
  /** A captured request lacked a price. Do not retroactively apply today's list rates. */
  readonly priceUnavailable?: boolean | undefined;
  readonly occurredAt: string;
};

export type LocalModelUsageEvent = Pick<
  ModelAnalyticsEvent,
  | "provider"
  | "model"
  | "inputTokens"
  | "cachedInputTokens"
  | "outputTokens"
  | "reasoningOutputTokens"
  | "totalTokens"
  | "occurredAt"
  | "priceUnavailable"
> & { readonly costUsd?: number | undefined };

const LOCAL_USAGE_KEY = "sparky:local-model-analytics:v1";
const MAX_LOCAL_EVENTS = 5_000;
const recentEventIds = new Set<string>();

function optionalNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

/**
 * Identifies one settled turn without storing IDs. The same turn is re-recorded each
 * time its thread is opened after a reload, so rows with the same completion time,
 * model and token counts are the same turn.
 */
function localTurnFingerprint(event: LocalModelUsageEvent): string | undefined {
  // Distinct incomplete turns can share a timestamp, model and aggregate token count.
  // Without both counters only an exact in-memory event id can deduplicate them.
  if (event.inputTokens === undefined || event.outputTokens === undefined) return undefined;
  return JSON.stringify([
    event.occurredAt,
    event.provider,
    event.model,
    event.inputTokens ?? null,
    event.outputTokens ?? null,
    event.totalTokens ?? null,
  ]);
}

function withoutDuplicateTurns(
  events: ReadonlyArray<LocalModelUsageEvent>,
): LocalModelUsageEvent[] {
  const seen = new Set<string>();
  return events.filter((event) => {
    const fingerprint = localTurnFingerprint(event);
    if (fingerprint === undefined) return true;
    if (seen.has(fingerprint)) return false;
    seen.add(fingerprint);
    return true;
  });
}

function sanitizeLocalEvent(value: unknown): LocalModelUsageEvent | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const event = value as Record<string, unknown>;
  if (
    typeof event.provider !== "string" ||
    typeof event.model !== "string" ||
    typeof event.occurredAt !== "string" ||
    !Number.isFinite(Date.parse(event.occurredAt))
  ) {
    return undefined;
  }
  const inputTokens = optionalNumber(event.inputTokens);
  const cachedInputTokens = optionalNumber(event.cachedInputTokens);
  const outputTokens = optionalNumber(event.outputTokens);
  const reasoningOutputTokens = optionalNumber(event.reasoningOutputTokens);
  const totalTokens = optionalNumber(event.totalTokens);
  const storedCostUsd = optionalNumber(event.costUsd);
  const costUsd =
    storedCostUsd ??
    (event.priceUnavailable === true
      ? undefined
      : estimateModelApiCostUsd(event.model, {
          inputTokens,
          cachedInputTokens,
          outputTokens,
          reasoningOutputTokens,
        }));
  return {
    provider: event.provider,
    model: event.model,
    ...(inputTokens === undefined ? {} : { inputTokens }),
    ...(cachedInputTokens === undefined ? {} : { cachedInputTokens }),
    ...(outputTokens === undefined ? {} : { outputTokens }),
    ...(reasoningOutputTokens === undefined ? {} : { reasoningOutputTokens }),
    ...(totalTokens === undefined ? {} : { totalTokens }),
    ...(costUsd === undefined ? {} : { costUsd }),
    ...(event.priceUnavailable === true ? { priceUnavailable: true } : {}),
    occurredAt: event.occurredAt,
  };
}

export function readLocalModelAnalyticsEvents(): ReadonlyArray<LocalModelUsageEvent> {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_USAGE_KEY) ?? "[]";
    const stored: unknown = JSON.parse(raw);
    if (!Array.isArray(stored)) return [];
    // Drop repeated rows for the same turn written before duplicates were prevented.
    const events = withoutDuplicateTurns(
      stored
        .map(sanitizeLocalEvent)
        .filter((event): event is LocalModelUsageEvent => event !== undefined),
    );
    // Rewrite legacy rows so old event IDs and duplicate turns are removed as soon as read.
    const sanitized = JSON.stringify(events);
    if (sanitized !== raw) window.localStorage.setItem(LOCAL_USAGE_KEY, sanitized);
    return events;
  } catch {
    return [];
  }
}

function storeLocalModelAnalyticsEvent(event: ModelAnalyticsEvent): void {
  if (typeof window === "undefined" || recentEventIds.has(event.eventId)) return;
  try {
    // A cost the provider reported is authoritative; estimate only when it did not.
    const costUsd =
      event.costUsd ??
      (event.priceUnavailable ? undefined : estimateModelApiCostUsd(event.model, event));
    const savedEvent: LocalModelUsageEvent = {
      provider: event.provider,
      model: event.model,
      ...(event.inputTokens === undefined ? {} : { inputTokens: event.inputTokens }),
      ...(event.cachedInputTokens === undefined
        ? {}
        : { cachedInputTokens: event.cachedInputTokens }),
      ...(event.outputTokens === undefined ? {} : { outputTokens: event.outputTokens }),
      ...(event.reasoningOutputTokens === undefined
        ? {}
        : { reasoningOutputTokens: event.reasoningOutputTokens }),
      ...(event.totalTokens === undefined ? {} : { totalTokens: event.totalTokens }),
      ...(costUsd === undefined ? {} : { costUsd }),
      ...(event.priceUnavailable ? { priceUnavailable: true } : {}),
      occurredAt: event.occurredAt,
    };
    const events = [...readLocalModelAnalyticsEvents()];
    // The turn may already be stored from an earlier page load, which cleared recentEventIds.
    const fingerprint = localTurnFingerprint(savedEvent);
    if (
      fingerprint !== undefined &&
      events.some((stored) => localTurnFingerprint(stored) === fingerprint)
    )
      return;
    events.push(savedEvent);
    window.localStorage.setItem(LOCAL_USAGE_KEY, JSON.stringify(events.slice(-MAX_LOCAL_EVENTS)));
    recentEventIds.add(event.eventId);
    if (recentEventIds.size > MAX_LOCAL_EVENTS) {
      const oldestEventId = recentEventIds.values().next().value;
      if (oldestEventId !== undefined) recentEventIds.delete(oldestEventId);
    }
  } catch {
    // Analytics are best-effort when browser storage is unavailable or full.
  }
}

/**
 * Records model metadata only in this browser; prompts, responses, IDs, and tool payloads are
 * excluded.
 */
export function recordModelAnalyticsEvent(event: ModelAnalyticsEvent): void {
  storeLocalModelAnalyticsEvent(event);
}
