# Sparky account API

The account and Teams backend has two parts. Storage is Convex only.

- **`convex/`**: the database and all logic. Tables, mutations and queries for accounts, usage and Teams.
  Convex is the only place state lives.
- **`src/`**: a stateless Cloudflare Worker (`wrangler.toml`). It verifies the Clerk session token, checks
  the request, and calls Convex. It holds the secrets. The Worker uses no KV, D1, R2, Durable Objects or
  Queues.

## Deploy

1. Deploy Convex: `pnpm --filter @sparky/account-api convex:deploy`. This regenerates `convex/_generated`.
   Set the Convex environment variable `WORKER_SHARED_SECRET` to a long random string.
2. Deploy the Worker: `pnpm --filter @sparky/account-api deploy`, after setting its secrets:
   - `wrangler secret put CONVEX_URL` (the `https://<deployment>.convex.cloud` URL from step 1)
   - `wrangler secret put WORKER_SHARED_SECRET` (the same value as in Convex)
3. Point the desktop at the Worker with `VITE_ACCOUNT_API_URL=https://<worker-url>`.

`CLERK_ISSUER` and `CLERK_AUDIENCE` are public values in `wrangler.toml`. The issuer is set to the live
Sparky Clerk instance (`https://clerk.auth.sparky.llc`). Confirm it before deploying.

## Clerk setup

Teams identify people by username, taken only from a verified token claim. In each Clerk instance:
Sessions → Customize session token:

```json
{ "aud": "sparky-relay", "username": "{{user.username}}" }
```

Usernames must be enabled. Without the `username` claim, every Teams route returns `403 username_required`.

## Local development

- `pnpm --filter @sparky/account-api convex:dev` runs Convex against a dev deployment.
- `pnpm --filter @sparky/account-api dev` runs the Worker through `wrangler dev`. It needs `.dev.vars`
  with `CONVEX_URL`, `WORKER_SHARED_SECRET`, and optionally `CLERK_ISSUER` for a dev Clerk instance.

## Behaviour

- **Login persistence.** The Worker does not store sessions. Clients keep their Clerk session and get fresh
  tokens without a server-side session record, so an app restart does not sign anyone out because of storage limits.
- **Realtime.** Chat and state changes are an append-only per-team event log in Convex. Clients long-poll
  `GET /v1/teams/:id/events?after=<seq>&waitMs=20000`. The Worker polls Convex about once a second while
  waiting.
- **Invites.** Invitees aren't team members yet, so their invites don't appear in a team log. Each username
  has an `inboxes` version that moves when its invites are sent or answered. Clients long-poll
  `GET /v1/invites/events?after=<version>&waitMs=20000` and re-read `GET /v1/teams` when it moves.
- **Authorization and consent.** Membership, roles, consent and the `@Sparky` rules are enforced inside
  the Convex functions, using the shared rules in `packages/shared/src/sparkyAgent.ts`. Clients are never trusted.

## Tests

`pnpm --filter @sparky/account-api test` runs the Convex functions with `convex-test` and the HTTP surface
against them. Typecheck with `pnpm --filter @sparky/account-api typecheck`.

The generated files in `convex/_generated` were written by hand because codegen needs a configured
deployment. Running `convex codegen` after you link a deployment regenerates them. Commit the result.
