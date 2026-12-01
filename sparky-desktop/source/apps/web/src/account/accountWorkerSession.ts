const DEFAULT_WORKER_URL = "https://auth.sparky.llc";
// The storage keys keep their original names so that an installed app stays
// signed in across this change.
const SESSION_STORAGE_KEY = "sparky.plugin-session.v1";
const PENDING_SESSION_REVOKE_STORAGE_KEY = "sparky.plugin-session-revoke.v1";

let inMemorySessionToken: string | null | undefined;

export interface AccountWorkerSession {
  readonly sessionToken: string;
  readonly user: { readonly id: string; readonly email: string | null };
}

export interface AccountAnalyticsEvent {
  readonly type: "prompt" | "model_call" | "model_request" | "agent_call";
  readonly eventId?: string;
  readonly model?: string | null;
  readonly provider?: string | null;
}

function workerBaseUrl(): string {
  const configured = import.meta.env.VITE_SPARKY_PLUGIN_WORKER_URL?.trim() || DEFAULT_WORKER_URL;
  return configured.replace(/\/$/u, "");
}

async function workerFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const retryDelaysMs = [0, 300, 900] as const;
  let lastError: unknown;
  for (const [attempt, delayMs] of retryDelaysMs.entries()) {
    if (delayMs > 0) await new Promise((resolve) => window.setTimeout(resolve, delayMs));
    try {
      return await fetch(input, init);
    } catch (error: unknown) {
      lastError = error;
      if (attempt === retryDelaysMs.length - 1) {
        throw new Error(
          "Sparky's account service could not be reached. Check your connection and try again.",
          { cause: error },
        );
      }
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error("Sparky's account service is unavailable.");
}

async function readJson<T>(response: Response): Promise<T> {
  const value = (await response.json().catch(() => ({}))) as T & {
    readonly error?: string;
  };
  if (!response.ok) {
    throw new Error(
      typeof value.error === "string"
        ? value.error
        : `Request failed with HTTP ${response.status}.`,
    );
  }
  return value;
}

export function loadAccountSessionToken(): string | null {
  if (inMemorySessionToken !== undefined) return inMemorySessionToken;
  try {
    const value = window.localStorage.getItem(SESSION_STORAGE_KEY)?.trim() ?? "";
    inMemorySessionToken = value.length >= 20 ? value : null;
    return inMemorySessionToken;
  } catch {
    return null;
  }
}

function writeLocalSessionToken(token: string | null): void {
  try {
    if (token) window.localStorage.setItem(SESSION_STORAGE_KEY, token);
    else window.localStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Local storage is only a web/fallback persistence mechanism.
  }
}

function persistAccountSessionToken(token: string | null): void {
  inMemorySessionToken = token;
  writeLocalSessionToken(token);
}

export async function loadPersistedAccountSessionToken(): Promise<string | null> {
  const desktopBridge = window.desktopBridge;
  if (typeof desktopBridge?.getAccountSessionToken === "function") {
    const secureToken = await desktopBridge.getAccountSessionToken().catch(() => null);
    if (typeof secureToken === "string" && secureToken.length >= 20) {
      // Do not copy the encrypted-store value back into plaintext localStorage.
      inMemorySessionToken = secureToken;
      return secureToken;
    }
  }
  const localToken = loadAccountSessionToken();
  if (localToken && typeof desktopBridge?.setAccountSessionToken === "function") {
    await persistAccountSessionTokenDurably(localToken);
  }
  return localToken;
}

async function persistAccountSessionTokenDurably(token: string | null): Promise<void> {
  const desktopBridge = window.desktopBridge;
  if (typeof desktopBridge?.setAccountSessionToken === "function") {
    inMemorySessionToken = token;
    const persisted = await desktopBridge.setAccountSessionToken(token).catch(() => false);
    if (persisted) {
      writeLocalSessionToken(null);
    } else {
      writeLocalSessionToken(token);
    }
    return;
  }
  persistAccountSessionToken(token);
}

function loadPendingSessionRevocations(): string[] {
  try {
    const raw = window.localStorage.getItem(PENDING_SESSION_REVOKE_STORAGE_KEY)?.trim() ?? "";
    if (!raw) return [];
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (value): value is string => typeof value === "string" && value.length >= 20,
        );
      }
    } catch {
      // Migrate the first version of this value, which stored one raw token.
    }
    return raw.length >= 20 ? [raw] : [];
  } catch {
    return [];
  }
}

function persistPendingSessionRevocations(tokens: readonly string[]): void {
  try {
    if (tokens.length > 0) {
      window.localStorage.setItem(
        PENDING_SESSION_REVOKE_STORAGE_KEY,
        JSON.stringify([...new Set(tokens)]),
      );
    } else {
      window.localStorage.removeItem(PENDING_SESSION_REVOKE_STORAGE_KEY);
    }
  } catch {
    // A failed local-storage write cannot prevent the local session from being
    // cleared. The worker-side session still has its normal revocation path.
  }
}

function authenticatedHeaders(sessionToken: string): HeadersInit {
  return { Authorization: `Bearer ${sessionToken}`, "Content-Type": "application/json" };
}

async function revokeAccountSessionRemotely(sessionToken: string): Promise<boolean> {
  try {
    const response = await fetch(`${workerBaseUrl()}/v1/session`, {
      method: "DELETE",
      headers: authenticatedHeaders(sessionToken),
    });
    // An already-invalid token is fully revoked from the client's perspective.
    return response.ok || response.status === 401;
  } catch {
    return false;
  }
}

export async function retryPendingAccountSessionRevocation(): Promise<void> {
  const pendingTokens = loadPendingSessionRevocations();
  for (const pendingToken of pendingTokens) {
    if (await revokeAccountSessionRemotely(pendingToken)) {
      persistPendingSessionRevocations(
        loadPendingSessionRevocations().filter((token) => token !== pendingToken),
      );
    }
  }
}

/**
 * Exchanges a Clerk JWT for an opaque account session token and persists it so
 * the next launch can restore the signed-in account without another sign-in.
 */
export async function createAccountSession(clerkJwt: string): Promise<AccountWorkerSession> {
  await retryPendingAccountSessionRevocation();
  const response = await workerFetch(`${workerBaseUrl()}/v1/session`, {
    method: "POST",
    headers: { Authorization: `Bearer ${clerkJwt}`, "Content-Type": "application/json" },
    body: "{}",
  });
  const session = await readJson<AccountWorkerSession>(response);
  await persistAccountSessionTokenDurably(session.sessionToken);
  return session;
}

export async function recordAccountAnalyticsEvent(input: AccountAnalyticsEvent): Promise<void> {
  const sessionToken = loadAccountSessionToken();
  if (!sessionToken) return;
  const response = await fetch(`${workerBaseUrl()}/v1/analytics/events`, {
    method: "POST",
    headers: authenticatedHeaders(sessionToken),
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    throw new Error(`Analytics endpoint returned HTTP ${response.status}.`);
  }
}

export async function clearAccountSession(expectedSessionToken?: string): Promise<void> {
  const sessionToken = loadAccountSessionToken();
  // A restore request can finish after a newer sign-in has already persisted a
  // replacement token. Never revoke or clear that newer session while cleaning
  // up the token that failed to restore.
  if (expectedSessionToken !== undefined && sessionToken !== expectedSessionToken) return;
  if (sessionToken) {
    persistPendingSessionRevocations([...loadPendingSessionRevocations(), sessionToken]);
  }
  await persistAccountSessionTokenDurably(null);
  if (sessionToken && (await revokeAccountSessionRemotely(sessionToken))) {
    persistPendingSessionRevocations(
      loadPendingSessionRevocations().filter((token) => token !== sessionToken),
    );
  }
}
