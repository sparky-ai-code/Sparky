import { api } from "../convex/_generated/api.js";
import type { AccountPrincipal } from "./auth.ts";
import type { ConvexCaller } from "./teams/convexTeamsService.ts";
import type { Result } from "../convex/lib.js";

export class RequestValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RequestValidationError";
  }
}

export interface AccountGateway {
  snapshot(principal: AccountPrincipal): Promise<unknown>;
  updateProfile(principal: AccountPrincipal, body: string): Promise<unknown>;
  upsertDevice(principal: AccountPrincipal, body: string): Promise<unknown>;
  recordUsageEvent(principal: AccountPrincipal, body: string): Promise<{ accepted: boolean }>;
}

/** Account and usage routes. Storage is Convex; this layer only validates and forwards. */
export function createAccountGateway(caller: ConvexCaller, workerSecret: string): AccountGateway {
  const call = async <T>(kind: "query" | "mutation", ref: unknown, args: Record<string, unknown>): Promise<T> => {
    const outcome = (await caller[kind](ref, { workerSecret, ...args })) as Result<T>;
    if (outcome.ok) return outcome.value;
    throw new RequestValidationError(outcome.message);
  };

  return {
    snapshot: async (principal) =>
      call("mutation", api.accounts.snapshot, {
        userId: principal.userId,
        ...(principal.sessionId ? { sessionId: principal.sessionId } : {}),
        issuedAt: toMillis(principal.issuedAt),
        expiresAt: toMillis(principal.expiresAt),
      }),
    updateProfile: async (principal, body) =>
      call("mutation", api.accounts.updateProfile, { userId: principal.userId, ...parseProfileInput(body) }),
    upsertDevice: async (principal, body) =>
      call("mutation", api.accounts.upsertDevice, { userId: principal.userId, ...parseDeviceInput(body) }),
    recordUsageEvent: async (principal, body) =>
      call("mutation", api.accounts.recordUsageEvent, { userId: principal.userId, ...parseUsageEventInput(body) }),
  };
}

function toMillis(value: Date | undefined): number | null {
  return value ? value.getTime() : null;
}

export function parseJsonObject(body: string): Record<string, unknown> {
  if (!body.trim()) return {};
  try {
    const value: unknown = JSON.parse(body);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value as Record<string, unknown>;
  } catch {
    throw new RequestValidationError("Request body must be a JSON object.");
  }
}

function optionalText(value: unknown, key: string, maxLength: number): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new RequestValidationError(`${key} must be text.`);
  const text = value.trim();
  if (text.length > maxLength) throw new RequestValidationError(`${key} is too long.`);
  return text || undefined;
}

function requiredText(value: unknown, key: string, maxLength: number): string {
  const text = optionalText(value, key, maxLength);
  if (!text) throw new RequestValidationError(`${key} is required.`);
  return text;
}

function optionalUrl(value: unknown, key: string): string | undefined {
  const text = optionalText(value, key, 2_000);
  if (!text) return undefined;
  try {
    const url = new URL(text);
    if (url.protocol !== "https:") throw new Error();
    return url.toString();
  } catch {
    throw new RequestValidationError(`${key} must be an HTTPS URL.`);
  }
}

export function parseProfileInput(body: string) {
  const input = parseJsonObject(body);
  const displayName = optionalText(input.displayName, "displayName", 160);
  const avatarUrl = optionalUrl(input.avatarUrl, "avatarUrl");
  return {
    ...(displayName === undefined ? {} : { displayName }),
    ...(avatarUrl === undefined ? {} : { avatarUrl }),
  };
}

export function parseDeviceInput(body: string) {
  const input = parseJsonObject(body);
  const fields = {
    label: optionalText(input.label, "label", 160),
    deviceType: optionalText(input.deviceType, "deviceType", 32),
    platform: optionalText(input.platform, "platform", 64),
    osVersion: optionalText(input.osVersion, "osVersion", 64),
    appVersion: optionalText(input.appVersion, "appVersion", 64),
    browser: optionalText(input.browser, "browser", 128),
  };
  return {
    deviceId: requiredText(input.deviceId, "deviceId", 160),
    ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)),
  };
}

export function parseUsageEventInput(body: string) {
  const input = parseJsonObject(body);
  const numeric = (key: string): number | undefined => {
    const value = input[key];
    if (value === undefined) return undefined;
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
      throw new RequestValidationError(`${key} must be a non-negative number.`);
    }
    return value;
  };
  const occurredAt = requiredText(input.occurredAt, "occurredAt", 64);
  const occurredMs = Date.parse(occurredAt);
  if (Number.isNaN(occurredMs)) throw new RequestValidationError("occurredAt must be an ISO timestamp.");

  const text = {
    deviceId: optionalText(input.deviceId, "deviceId", 160),
    environmentId: optionalText(input.environmentId, "environmentId", 200),
    threadId: optionalText(input.threadId, "threadId", 200),
    turnId: optionalText(input.turnId, "turnId", 200),
    provider: optionalText(input.provider, "provider", 100),
    providerInstanceId: optionalText(input.providerInstanceId, "providerInstanceId", 160),
  };
  const counts = {
    inputTokens: numeric("inputTokens"),
    cachedInputTokens: numeric("cachedInputTokens"),
    outputTokens: numeric("outputTokens"),
    reasoningOutputTokens: numeric("reasoningOutputTokens"),
    totalTokens: numeric("totalTokens"),
    toolUses: numeric("toolUses"),
    costUsd: numeric("costUsd"),
  };
  return {
    eventId: requiredText(input.eventId, "eventId", 200),
    model: requiredText(input.model, "model", 200),
    occurredAt: occurredMs,
    ...Object.fromEntries(Object.entries({ ...text, ...counts }).filter(([, value]) => value !== undefined)),
  };
}
