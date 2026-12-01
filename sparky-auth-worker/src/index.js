const GITHUB_TOKEN_URL = "https://github.com/login/oauth/access_token";
const GITHUB_API = "https://api.github.com";
const GITHUB_API_VERSION = "2022-11-28";
const MAX_BODY_BYTES = 64 * 1024;
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;
const jwksCache = new Map();

function securityHeaders() {
  return {
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "no-store, max-age=0",
    Pragma: "no-cache",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  };
}

function json(value, status = 200, extraHeaders = {}) {
  return Response.json(value, { status, headers: { ...securityHeaders(), ...extraHeaders } });
}

function fail(message, status = 400, code = "bad_request") {
  return json({ error: message, code }, status);
}

function requireStore(env) {
  if (!env.PLUGIN_STORE || typeof env.PLUGIN_STORE.get !== "function") {
    throw new Error("PLUGIN_STORE KV binding is not configured.");
  }
  return env.PLUGIN_STORE;
}


function requireEncryptionSecret(env) {
  const secret = env.PLUGIN_TOKEN_ENCRYPTION_KEY?.trim();
  if (!secret) throw new Error("PLUGIN_TOKEN_ENCRYPTION_KEY is not configured.");
  return secret;
}

function requireGitHubConfig(env) {
  const clientId = env.GITHUB_CLIENT_ID?.trim();
  const clientSecret = env.GITHUB_CLIENT_SECRET?.trim();
  if (!clientId || clientId === "REPLACE_WITH_GITHUB_APP_CLIENT_ID") {
    throw new Error("GITHUB_CLIENT_ID is not configured.");
  }
  if (!clientSecret) throw new Error("GITHUB_CLIENT_SECRET is not configured.");
  return { clientId, clientSecret };
}

function isLoopbackRedirect(value) {
  try {
    const url = new URL(value);
    return (
      url.protocol === "http:" &&
      url.hostname === "127.0.0.1" &&
      url.port.length > 0 &&
      url.pathname === "/github/oauth/callback" &&
      url.search === "" &&
      url.hash === "" &&
      url.username === "" &&
      url.password === ""
    );
  } catch {
    return false;
  }
}

function isPkceVerifier(value) {
  return typeof value === "string" && /^[A-Za-z0-9._~-]{43,128}$/u.test(value);
}

function isOpaqueToken(value) {
  return typeof value === "string" && value.length >= 20 && value.length <= 4096 && !/\s/u.test(value);
}

async function readJson(request) {
  const declaredLength = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    throw new Error("Request body is too large.");
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
    throw new Error("Request body is too large.");
  }
  if (!text.trim()) return {};
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Expected a JSON object.");
  }
  return parsed;
}

function bytesToBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

function base64UrlToBytes(value) {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function randomToken(bytes = 32) {
  const value = new Uint8Array(bytes);
  crypto.getRandomValues(value);
  return bytesToBase64Url(value);
}

async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return bytesToBase64Url(new Uint8Array(digest));
}

function decodeJwtPart(value) {
  return JSON.parse(new TextDecoder().decode(base64UrlToBytes(value)));
}

function clerkIssuerFromPublishableKey(key) {
  if (typeof key !== "string" || !/^pk_(?:test|live)_/u.test(key)) return null;
  try {
    const encoded = key.split("_")[2];
    if (!encoded) return null;
    const domain = new TextDecoder().decode(base64UrlToBytes(encoded)).replace(/\$$/u, "");
    return domain ? `https://${domain}` : null;
  } catch {
    return null;
  }
}

async function getJwks(issuer) {
  const cached = jwksCache.get(issuer);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const response = await fetch(`${issuer.replace(/\/$/u, "")}/.well-known/jwks.json`, {
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error("Unable to load Clerk signing keys.");
  const value = await response.json();
  if (!value || !Array.isArray(value.keys)) throw new Error("Clerk JWKS response is invalid.");
  jwksCache.set(issuer, { value, expiresAt: Date.now() + 10 * 60_000 });
  return value;
}

async function verifyClerkJwt(token, env) {
  if (!isOpaqueToken(token)) throw new Error("Invalid Clerk session token.");
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Invalid Clerk session token.");
  const header = decodeJwtPart(parts[0]);
  const payload = decodeJwtPart(parts[1]);
  if (header.alg !== "RS256" || typeof header.kid !== "string") {
    throw new Error("Unsupported Clerk signing algorithm.");
  }
  const configuredIssuer = env.CLERK_ISSUER?.trim() || clerkIssuerFromPublishableKey(env.CLERK_PUBLISHABLE_KEY?.trim());
  if (!configuredIssuer) throw new Error("CLERK_PUBLISHABLE_KEY or CLERK_ISSUER is not configured.");
  if (payload.iss !== configuredIssuer && payload.iss !== `${configuredIssuer}/`) {
    throw new Error("Clerk token issuer does not match this Sparky deployment.");
  }
  const now = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || payload.exp <= now - 30) throw new Error("Clerk token expired.");
  if (typeof payload.nbf === "number" && payload.nbf > now + 30) throw new Error("Clerk token is not active yet.");
  if (typeof payload.sub !== "string" || payload.sub.length === 0) throw new Error("Clerk token is missing a subject.");
  const jwks = await getJwks(configuredIssuer);
  const jwk = jwks.keys.find((candidate) => candidate.kid === header.kid && candidate.kty === "RSA");
  if (!jwk) throw new Error("Clerk signing key is unknown.");
  const key = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const signingInput = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const signature = base64UrlToBytes(parts[2]);
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, signature, signingInput);
  if (!valid) throw new Error("Clerk token signature is invalid.");
  return {
    userId: payload.sub,
    email: typeof payload.email === "string" ? payload.email : null,
    sessionId: typeof payload.sid === "string" ? payload.sid : null,
  };
}

async function createAccountSession(request, env) {
  const authorization = request.headers.get("authorization") || "";
  if (!authorization.startsWith("Bearer ")) {
    return fail("A Clerk session token is required.", 401, "unauthorized");
  }
  const identity = await verifyClerkJwt(authorization.slice(7).trim(), env);
  // The "plugin-session" type string is the sealed-token format that installed
  // desktop clients already hold. Keep it so their saved sessions still work.
  const token = await sealStateless(
    {
      type: "plugin-session",
      userId: identity.userId,
      email: identity.email,
      sessionId: identity.sessionId,
      expiresAt: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
    },
    env,
  );
  return json({
    sessionToken: token,
    user: { id: identity.userId, email: identity.email },
  });
}

export async function authenticateAccountSession(request, env) {
  const authorization = request.headers.get("authorization") || "";
  if (!authorization.startsWith("Bearer ")) return null;
  const token = authorization.slice(7).trim();
  if (!isOpaqueToken(token)) return null;
  const value = await openStateless(token, env);
  if (
    value &&
    value.type === "plugin-session" &&
    typeof value.userId === "string" &&
    typeof value.expiresAt === "number" &&
    value.expiresAt > Math.floor(Date.now() / 1000)
  ) {
    return {
      token,
      userId: value.userId,
      email: typeof value.email === "string" ? value.email : null,
      sessionId: typeof value.sessionId === "string" ? value.sessionId : null,
    };
  }

  // Keep sessions issued before the stateless-token migration usable while
  // existing desktop installs rotate onto the current format.
  const legacy = await requireStore(env).get(`session:${await sha256(token)}`, "json").catch(() => null);
  if (
    !legacy ||
    typeof legacy.userId !== "string" ||
    (typeof legacy.expiresAt === "number" && legacy.expiresAt <= Math.floor(Date.now() / 1000))
  ) return null;
  return {
    token,
    userId: legacy.userId,
    email: typeof legacy.email === "string" ? legacy.email : null,
    sessionId: typeof legacy.sessionId === "string" ? legacy.sessionId : null,
  };
}

async function restoreClerkSession(request, env) {
  const accountSession = await authenticateAccountSession(request, env);
  if (!accountSession || !accountSession.sessionId) {
    return fail("Sparky session is missing or expired.", 401, "unauthorized");
  }
  const secretKey = env.CLERK_SECRET_KEY?.trim() || "";
  if (!secretKey) {
    return fail("Clerk session restore is not configured.", 503, "configuration_error");
  }
  const response = await fetch(
    `https://api.clerk.com/v1/sessions/${encodeURIComponent(accountSession.sessionId)}/tokens`,
    {
      method: "POST",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
      },
      body: "{}",
    },
  );
  const value = await response.json().catch(() => null);
  if (!response.ok || typeof value?.jwt !== "string") {
    return fail("Clerk could not refresh the saved Sparky session.", 401, "unauthorized");
  }
  const identity = await verifyClerkJwt(value.jwt, env);
  if (identity.userId !== accountSession.userId || identity.sessionId !== accountSession.sessionId) {
    return fail("The saved Sparky session identity did not match.", 401, "unauthorized");
  }
  return json({
    token: value.jwt,
    sessionId: identity.sessionId,
    user: { id: identity.userId, email: identity.email },
  });
}

async function revokeAccountSession(request, env) {
  const authorization = request.headers.get("authorization") || "";
  if (!authorization.startsWith("Bearer ")) {
    return fail("Sparky session is missing or expired.", 401, "unauthorized");
  }
  const token = authorization.slice(7).trim();
  if (!isOpaqueToken(token)) {
    return fail("Sparky session is missing or expired.", 401, "unauthorized");
  }
  // Logout clears the persistent client token. Keep this path off KV so auth
  // remains available after the namespace's daily quota is exhausted.
  return json({ revoked: true });
}

async function encryptionKey(env) {
  const raw = requireEncryptionSecret(env);
  const bytes = base64UrlToBytes(raw);
  if (bytes.byteLength !== 32) {
    throw new Error("PLUGIN_TOKEN_ENCRYPTION_KEY must be a base64url-encoded 32-byte key.");
  }
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function sealStateless(value, env) {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await encryptionKey(env),
    new TextEncoder().encode(JSON.stringify(value)),
  );
  return `s1.${bytesToBase64Url(iv)}.${bytesToBase64Url(new Uint8Array(ciphertext))}`;
}

async function openStateless(token, env) {
  const parts = typeof token === "string" ? token.split(".") : [];
  if (parts.length !== 3 || parts[0] !== "s1") return null;
  try {
    const cleartext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64UrlToBytes(parts[1]) },
      await encryptionKey(env),
      base64UrlToBytes(parts[2]),
    );
    const value = JSON.parse(new TextDecoder().decode(cleartext));
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}



async function githubTokenRequest(env, fields) {
  const { clientId, clientSecret } = requireGitHubConfig(env);
  const body = new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...fields });
  const response = await fetch(GITHUB_TOKEN_URL, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "Sparky-Auth-Broker" },
    body,
  });
  const value = await response.json().catch(() => ({}));
  if (!response.ok || typeof value.access_token !== "string") {
    throw new Error(typeof value.error_description === "string" ? value.error_description : typeof value.error === "string" ? value.error : `GitHub token endpoint returned HTTP ${response.status}.`);
  }
  return {
    access_token: value.access_token,
    token_type: typeof value.token_type === "string" ? value.token_type : "bearer",
    expires_in: typeof value.expires_in === "number" ? value.expires_in : null,
    refresh_token: typeof value.refresh_token === "string" ? value.refresh_token : null,
    refresh_token_expires_in: typeof value.refresh_token_expires_in === "number" ? value.refresh_token_expires_in : null,
    scope: typeof value.scope === "string" ? value.scope : "",
  };
}

async function exchangeAuthorizationCode(request, env) {
  const body = await readJson(request);
  if (typeof body.code !== "string" || body.code.length < 8 || body.code.length > 2048) return fail("Invalid authorization code.");
  if (!isPkceVerifier(body.code_verifier)) return fail("Invalid PKCE verifier.");
  if (!isLoopbackRedirect(body.redirect_uri)) return fail("Invalid loopback redirect URI.");
  try {
    return json(await githubTokenRequest(env, { code: body.code, redirect_uri: body.redirect_uri, code_verifier: body.code_verifier }));
  } catch (error) {
    return fail(error instanceof Error ? error.message : "GitHub token exchange failed.", 502);
  }
}

async function refreshAccessToken(request, env) {
  const body = await readJson(request);
  if (!isOpaqueToken(body.refresh_token)) return fail("Invalid refresh token.");
  try {
    return json(await githubTokenRequest(env, { grant_type: "refresh_token", refresh_token: body.refresh_token }));
  } catch (error) {
    return fail(error instanceof Error ? error.message : "GitHub token refresh failed.", 502);
  }
}

async function revokeAuthorization(request, env) {
  const body = await readJson(request);
  if (!isOpaqueToken(body.access_token)) return fail("Invalid access token.");
  const { clientId, clientSecret } = requireGitHubConfig(env);
  const credentials = btoa(`${clientId}:${clientSecret}`);
  const response = await fetch(`${GITHUB_API}/applications/${encodeURIComponent(clientId)}/token`, {
    method: "DELETE",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Basic ${credentials}`,
      "Content-Type": "application/json",
      "X-GitHub-Api-Version": GITHUB_API_VERSION,
      "User-Agent": "Sparky-Auth-Broker",
    },
    body: JSON.stringify({ access_token: body.access_token }),
  });
  if (response.status === 204 || response.status === 404) return new Response(null, { status: 204, headers: securityHeaders() });
  return fail(`GitHub revoke request returned HTTP ${response.status}.`, 502);
}

export async function handleRequest(request, env) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: securityHeaders() });

  if (request.method === "GET" && url.pathname === "/health") {
    const githubClientId = env.GITHUB_CLIENT_ID?.trim() || "";
    return json({
      ok: true,
      githubClientIdConfigured: githubClientId.length > 0,
      clerkConfigured: Boolean(env.CLERK_ISSUER?.trim() || env.CLERK_PUBLISHABLE_KEY?.trim()),
      storeConfigured: Boolean(env.PLUGIN_STORE),
      tokenEncryptionConfigured: Boolean(env.PLUGIN_TOKEN_ENCRYPTION_KEY?.trim()),
    });
  }

  if (request.method === "POST" && url.pathname === "/v1/session") {
    try {
      return await createAccountSession(request, env);
    } catch (error) {
      return fail(error instanceof Error ? error.message : "Unable to create Sparky session.", 401, "unauthorized");
    }
  }

  if (request.method === "DELETE" && url.pathname === "/v1/session") {
    try {
      return await revokeAccountSession(request, env);
    } catch (error) {
      return fail(error instanceof Error ? error.message : "Unable to revoke Sparky session.", 500, "internal_error");
    }
  }

  if (request.method === "POST" && url.pathname === "/v1/clerk/restore") {
    try {
      return await restoreClerkSession(request, env);
    } catch (error) {
      return fail(error instanceof Error ? error.message : "Unable to restore the Clerk session.", 401, "unauthorized");
    }
  }

  if (request.method !== "POST") return fail("Not found.", 404, "not_found");
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().startsWith("application/json")) return fail("Content-Type must be application/json.", 415);
  try {
    if (url.pathname === "/v1/github/exchange") return await exchangeAuthorizationCode(request, env);
    if (url.pathname === "/v1/github/refresh") return await refreshAccessToken(request, env);
    if (url.pathname === "/v1/github/revoke") return await revokeAuthorization(request, env);
    return fail("Not found.", 404, "not_found");
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Request failed.", 400);
  }
}

export {
  clerkIssuerFromPublishableKey,
  isLoopbackRedirect,
  isPkceVerifier,
  requireStore,
  sha256,
  randomToken,
  sealStateless,
  openStateless,
  verifyClerkJwt,
};

export default {
  fetch(request, env) {
    return handleRequest(request, env);
  },
};
