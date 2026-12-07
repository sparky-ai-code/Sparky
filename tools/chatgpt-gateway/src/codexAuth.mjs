// Reads the ChatGPT sign-in created by Sparky's own `sparky --codex-login` flow, and refreshes
// its access token when needed. This does not implement OAuth itself: sign-in is delegated to
// the Sparky runtime (see bin/gateway.mjs login). Values here are never logged.
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { CODEX_AUTH_FILE } from "./config.mjs";

// Public OAuth client id used by Sparky's openai-codex provider (crates/sparky_ai/src/codex_auth.rs).
const OAUTH_CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann";
const OAUTH_TOKEN_URL = "https://auth.openai.com/oauth/token";
const REFRESH_BEFORE_EXPIRY_MS = 60_000;

const SIGN_IN_HINT = "No usable ChatGPT sign-in. Run: npm run login";

export function accountIdFromAccessToken(accessToken) {
  const parts = accessToken.split(".");
  if (parts.length !== 3) throw new Error("Access token is not a JWT");
  const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  const accountId = claims?.["https://api.openai.com/auth"]?.chatgpt_account_id;
  if (typeof accountId !== "string" || accountId.trim() === "") {
    throw new Error("Access token has no ChatGPT account ID");
  }
  return accountId;
}

export async function readCodexCredentials(file = CODEX_AUTH_FILE) {
  let raw;
  try {
    raw = await readFile(file, "utf8");
  } catch {
    throw new Error(SIGN_IN_HINT);
  }
  const auth = JSON.parse(raw);
  const tokens = auth.tokens;
  if (auth.auth_mode !== "codex_legacy" || !tokens?.access_token || !tokens?.refresh_token) {
    throw new Error(SIGN_IN_HINT);
  }
  return {
    access: tokens.access_token,
    refresh: tokens.refresh_token,
    accountId: tokens.account_id,
    expires: Number(tokens.expires),
  };
}

// Same JSON layout Sparky writes, so the Sparky app and this gateway can share one sign-in.
async function writeCodexCredentials(credentials, file = CODEX_AUTH_FILE) {
  await mkdir(dirname(file), { recursive: true });
  const temporary = join(dirname(file), `.codex-${randomUUID()}.tmp`);
  const value = {
    auth_mode: "codex_legacy",
    tokens: {
      access_token: credentials.access,
      refresh_token: credentials.refresh,
      account_id: credentials.accountId,
      expires: credentials.expires,
    },
  };
  await writeFile(temporary, JSON.stringify(value, null, 2), { mode: 0o600 });
  await rename(temporary, file);
}

export async function refreshCodexCredentials(current, file = CODEX_AUTH_FILE) {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: OAUTH_CLIENT_ID,
    refresh_token: current.refresh,
  });
  const response = await fetch(OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!response.ok) {
    // Deliberately omit the response body: it can contain token-related details.
    throw new Error(`ChatGPT token refresh failed (HTTP ${response.status}). Run: npm run login`);
  }
  const payload = await response.json();
  if (typeof payload.access_token !== "string" || payload.access_token === "") {
    throw new Error("ChatGPT token refresh returned no access token. Run: npm run login");
  }
  const accountId = accountIdFromAccessToken(payload.access_token);
  if (accountId !== current.accountId) {
    throw new Error("ChatGPT refresh returned a different account. Sign in again with: npm run login");
  }
  const refreshed = {
    access: payload.access_token,
    refresh: typeof payload.refresh_token === "string" && payload.refresh_token !== ""
      ? payload.refresh_token
      : current.refresh,
    accountId,
    expires: Date.now() + Number(payload.expires_in ?? 0) * 1000,
  };
  await writeCodexCredentials(refreshed, file);
  return refreshed;
}

let inflightRefresh = null;

// Returns credentials that are valid for at least another minute, refreshing if needed.
// Concurrent callers share a single refresh request.
export async function validCodexCredentials() {
  const current = await readCodexCredentials();
  if (current.expires - Date.now() > REFRESH_BEFORE_EXPIRY_MS) return current;
  inflightRefresh ??= refreshCodexCredentials(current).finally(() => {
    inflightRefresh = null;
  });
  return inflightRefresh;
}
