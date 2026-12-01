# Sparky auth worker

This Worker provides account sign-in for Sparky Desktop, the GitHub OAuth token exchange used by the desktop's GitHub integration, and privacy-safe usage counters.

Sparky account sign-in uses Clerk. The desktop renderer receives an opaque, encrypted Sparky session token. When the desktop relaunches, the Worker exchanges the saved session for a fresh short-lived Clerk session JWT. The Clerk secret key is never returned to the renderer. The Worker holds the Clerk secret key and the GitHub client secret. Provider access and refresh tokens are never returned to the renderer.

The Worker also hosts `/v1/clerk/desktop`, the isolated cross-origin Clerk sign-in surface used by Sparky Desktop.

## Public client IDs

OAuth client IDs are public values. Put them in `wrangler.toml` under `[vars]`; Wrangler injects them into the Worker deployment:

- `GITHUB_CLIENT_ID`
- `CLERK_PUBLISHABLE_KEY`

Do not put client secrets in `wrangler.toml`, Vite variables, the desktop installer, or source control.

Create a KV namespace and configure the `PLUGIN_STORE` binding in `wrangler.toml`. The binding keeps its historical name so existing deployments keep working.

## Worker secrets

Install the secrets directly into the Cloudflare Worker:

```sh
wrangler secret put GITHUB_CLIENT_SECRET
wrangler secret put CLERK_SECRET_KEY
wrangler secret put PLUGIN_TOKEN_ENCRYPTION_KEY
wrangler secret put ANALYTICS_ADMIN_TOKEN
```

`PLUGIN_TOKEN_ENCRYPTION_KEY` must be a base64url-encoded 32-byte random value. It encrypts the stateless desktop session tokens. Its name is kept for compatibility with existing deployments.

`CLERK_SECRET_KEY` is used only by the Worker to mint a fresh short-lived Clerk session JWT from the saved Clerk session when the desktop app relaunches. The encrypted session token is retained in the desktop app's local profile for 30 days; logout clears that local token.

## GitHub OAuth

GitHub keeps Sparky's native desktop OAuth flow. The Worker performs the code exchange, refresh, and revocation for the desktop's GitHub integration. Its OAuth App should allow the loopback callback:

```text
http://127.0.0.1/github/oauth/callback
```

## Clerk application

Create one Clerk application for Sparky and enable the sign-in methods you want. Copy its Publishable Key into `CLERK_PUBLISHABLE_KEY`.

In **Clerk Dashboard → Sessions → Customize session token**, add:

```json
{
  "aud": "sparky-relay"
}
```

For the separate account API, configure the same Clerk application:

```sh
CLERK_ISSUER=https://<your-clerk-frontend-api-domain>
CLERK_JWKS_URL=https://<your-clerk-frontend-api-domain>/.well-known/jwks.json
CLERK_AUDIENCE=sparky-relay
```

The relay currently keeps its historical `NEON_AUTH_*` variable names. Point those variables at Clerk:

```sh
NEON_AUTH_JWKS_URL=https://<your-clerk-frontend-api-domain>/.well-known/jwks.json
NEON_AUTH_ISSUER=https://<your-clerk-frontend-api-domain>
NEON_AUTH_AUDIENCE=sparky-relay
```

## Desktop configuration

Source builds need only the Worker origin:

```sh
VITE_SPARKY_PLUGIN_WORKER_URL=https://auth.sparky.llc
SPARKY_PLUGIN_WORKER_URL=https://auth.sparky.llc
```

Release builds should keep:

- `SPARKY_PLUGIN_WORKER_URL` → deployed Worker origin
- `SPARKY_GITHUB_CLIENT_ID` → Sparky GitHub OAuth app client ID
- `SPARKY_GITHUB_AUTH_BROKER_URL` → GitHub auth broker URL when it differs from the Worker

## Analytics

The Worker keeps privacy-safe per-Clerk-user counters in KV for signup/last-seen time, prompts, model calls/requests, and agent calls, with aggregate model and provider dimensions.

It does not store prompt text, responses, attachments, file paths, tool payloads, provider tokens, or conversation content.

## Deploy

From `sparky-auth-worker`:

```sh
npx wrangler deploy --name sparky-auth
```

After deployment, verify `/health`, Clerk sign-in and sign-out, session restore after relaunch, GitHub connect and refresh in the desktop app, and that analytics events are recorded for a signed-in account.
