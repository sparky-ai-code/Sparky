/** Worker bindings. Secrets come from `wrangler secret put`; nothing secret lives in the repo. */
export interface AccountWorkerEnv {
  /** Public. Clerk issuer, e.g. https://clerk.auth.sparky.llc (set in wrangler.toml). */
  readonly CLERK_ISSUER?: string;
  /** Optional override for the JWKS URL. Defaults to `<issuer>/.well-known/jwks.json`. */
  readonly CLERK_JWKS_URL?: string;
  /** Required `aud` of Sparky session tokens. */
  readonly CLERK_AUDIENCE?: string;
  /** Secret. The Convex deployment URL, e.g. https://<name>.convex.cloud. */
  readonly CONVEX_URL?: string;
  /** Secret. Shared with the Convex deployment (env var WORKER_SHARED_SECRET). */
  readonly WORKER_SHARED_SECRET?: string;
  /** Public. CORS origin for browser clients. Bearer tokens only, so "*" is safe. */
  readonly CORS_ORIGIN?: string;
}

export interface AccountApiConfig {
  readonly authJwksUrl: string;
  readonly authIssuer: string;
  readonly authAudience: string | null;
  readonly convexUrl: string;
  readonly workerSecret: string;
  readonly corsOrigin: string;
}

export function readAccountApiConfig(env: AccountWorkerEnv): AccountApiConfig {
  const issuer = required(env.CLERK_ISSUER, "CLERK_ISSUER");
  const jwksUrl =
    trimmed(env.CLERK_JWKS_URL) ?? `${issuer.replace(/\/$/u, "")}/.well-known/jwks.json`;
  return {
    authJwksUrl: jwksUrl,
    authIssuer: issuer,
    authAudience: trimmed(env.CLERK_AUDIENCE) ?? null,
    convexUrl: required(env.CONVEX_URL, "CONVEX_URL").replace(/\/$/u, ""),
    workerSecret: required(env.WORKER_SHARED_SECRET, "WORKER_SHARED_SECRET"),
    corsOrigin: trimmed(env.CORS_ORIGIN) ?? "*",
  };
}

function trimmed(value: string | undefined): string | undefined {
  const text = value?.trim();
  return text ? text : undefined;
}

function required(value: string | undefined, name: string): string {
  const text = trimmed(value);
  if (!text) throw new Error(`${name} is not configured for the Sparky account worker.`);
  return text;
}
