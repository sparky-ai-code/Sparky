import { readClerkAccountToken } from "../account/clerkRuntime";
import type { ChatMessage, Team, TeamRole } from "./teamsModel";

/**
 * Typed client for the hosted Teams API (apps/account-api). Auth is the Clerk
 * session token the account provider already holds; the server derives who
 * you are from that token, never from request bodies.
 */

const baseUrl = import.meta.env.VITE_ACCOUNT_API_URL?.trim().replace(/\/$/u, "") || null;

/**
 * DEV BUILDS ONLY. Lets tests fetch a short-lived Clerk token from a local
 * helper (`?user=<username>`) because a developer machine can't always sign in
 * through the desktop flow. Compiled out of production builds.
 */
const devTokenUrl = import.meta.env.DEV
  ? import.meta.env.VITE_TEAMS_DEV_TOKEN_URL?.trim() || null
  : null;

export const TEAMS_API_CONFIGURED = baseUrl !== null;
export const TEAMS_DEV_TOKEN_ENABLED = devTokenUrl !== null;

/**
 * True for a production build made without `VITE_ACCOUNT_API_URL`. Teams then
 * falls back to the local store, whose invites never leave this browser, so the
 * UI must say so instead of looking like it worked. Dev builds use that store on purpose.
 */
export const TEAMS_BACKEND_MISSING = !TEAMS_API_CONFIGURED && !import.meta.env.DEV;

export class TeamsApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "TeamsApiError";
    this.status = status;
    this.code = code;
  }
}

export interface TeamSnapshotDto extends Team {
  readonly seq: number;
  readonly you: string;
  readonly yourRole: TeamRole;
}

export interface TeamListDto {
  readonly username: string;
  readonly teams: ReadonlyArray<{ id: string; name: string; role: TeamRole; memberCount: number }>;
  readonly invites: ReadonlyArray<{
    id: string;
    teamId: string;
    teamName: string;
    fromUsername: string;
    createdAt: number;
  }>;
  /** Resume point for `invitesChanged`; read with the invites above. */
  readonly inboxVersion: number;
}

export interface TeamEventDto {
  readonly seq: number;
  readonly type: string;
  readonly actor: string | null;
  readonly payload: Record<string, unknown>;
  readonly createdAt: string;
}

async function readToken(devUser: string | null): Promise<string | null> {
  if (devTokenUrl) {
    if (!devUser) return null;
    const response = await fetch(`${devTokenUrl}?user=${encodeURIComponent(devUser)}`);
    if (!response.ok) return null;
    return ((await response.json()) as { token?: string }).token ?? null;
  }
  return readClerkAccountToken();
}

let devUserProvider: () => string | null = () => null;
/** Registered by the identity hook so the dev token helper knows who to mint for. */
export function setDevTokenUserProvider(provider: () => string | null): void {
  devUserProvider = provider;
}

export async function teamsRequest<T>(
  method: string,
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  if (!baseUrl) throw new TeamsApiError(0, "not_configured", "The Teams service isn't configured.");
  const token = await readToken(devUserProvider());
  if (!token) throw new TeamsApiError(401, "unauthorized", "Sign in to Sparky to use Teams.");
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    credentials: "omit",
    ...(signal ? { signal } : {}),
    headers: {
      authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  const parsed = text ? (JSON.parse(text) as unknown) : null;
  if (!response.ok) {
    const error = (parsed ?? {}) as { error?: string; message?: string };
    throw new TeamsApiError(
      response.status,
      error.error ?? "request_failed",
      error.message ?? friendlyStatus(response.status),
    );
  }
  return parsed as T;
}

function friendlyStatus(status: number): string {
  if (status === 401) return "Your Sparky session expired. Sign in again.";
  if (status === 403) return "You don't have permission to do that.";
  if (status === 404) return "That no longer exists.";
  if (status === 429) return "Slow down a little and try again.";
  return `The Teams service returned ${status}.`;
}

export interface SparkyRequestDto {
  readonly teamId: string;
  readonly requestId: string;
  readonly createdAt: number;
}

export interface ClaimedSparkyRequestDto {
  readonly systemPrompt: string;
  readonly prompt: string;
  readonly model: string;
}

/**
 * Team @Sparky requests that this user answers on their own machine. The
 * server only returns the prompt to the requester, and only after a claim.
 */
export const sparkyRequestsApi = {
  pending: () => teamsRequest<{ requests: SparkyRequestDto[] }>("GET", "/v1/sparky/requests"),
  claim: (teamId: string, requestId: string) =>
    teamsRequest<ClaimedSparkyRequestDto>(
      "POST",
      `/v1/teams/${teamId}/sparky-requests/${requestId}/claim`,
      {},
    ),
  complete: (teamId: string, requestId: string, outcome: { text: string } | { error: string }) =>
    teamsRequest<void>("POST", `/v1/teams/${teamId}/sparky-requests/${requestId}/complete`, outcome),
};

export const teamsApi = {
  list: () => teamsRequest<TeamListDto>("GET", "/v1/teams"),
  snapshot: (teamId: string) => teamsRequest<TeamSnapshotDto>("GET", `/v1/teams/${teamId}`),
  events: (teamId: string, after: number, signal: AbortSignal) =>
    teamsRequest<{ events: TeamEventDto[]; seq: number }>(
      "GET",
      `/v1/teams/${teamId}/events?after=${after}&waitMs=20000`,
      undefined,
      signal,
    ),
  /** Returns once the caller's invites change after `after`, or after ~20s with the same version. */
  invitesChanged: (after: number, signal: AbortSignal) =>
    teamsRequest<{ version: number }>(
      "GET",
      `/v1/invites/events?after=${after}&waitMs=20000`,
      undefined,
      signal,
    ),
};

/** Applies a `message.created` event to a team's message list (idempotent). */
export function messageFromEvent(event: TeamEventDto): ChatMessage | null {
  if (event.type !== "message.created") return null;
  const payload = event.payload as {
    id?: string;
    text?: string;
    author?: { kind?: string; username?: string };
  };
  if (typeof payload.text !== "string") return null;
  return {
    id: payload.id ?? `evt_${event.seq}`,
    author:
      payload.author?.kind === "member" && payload.author.username
        ? { kind: "member", username: payload.author.username }
        : { kind: "sparky" },
    text: payload.text,
    createdAt: new Date(event.createdAt).getTime(),
  };
}
