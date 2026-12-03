import { ConvexHttpClient } from "convex/browser";

import { createAccountAuthenticator, type AccountPrincipal } from "./auth.ts";
import { createAccountGateway } from "./account.ts";
import { createAccountApi } from "./api.ts";
import { readAccountApiConfig, type AccountWorkerEnv } from "./config.ts";
import { createConvexTeamsService, type ConvexCaller } from "./teams/convexTeamsService.ts";

type Env = AccountWorkerEnv;

// Module-scope caches live for the isolate. They hold no user data: the JWKS
// set and the Convex client are both safe to share across requests.
let cachedKey: string | null = null;
let cachedHandler: ((request: Request) => Promise<Response>) | null = null;

function handlerFor(env: Env): (request: Request) => Promise<Response> {
  const config = readAccountApiConfig(env);
  const key = `${config.convexUrl}|${config.authJwksUrl}|${config.authIssuer}|${config.authAudience ?? ""}|${config.workerSecret}`;
  if (cachedHandler && cachedKey === key) return cachedHandler;

  const client = new ConvexHttpClient(config.convexUrl);
  const caller: ConvexCaller = {
    mutation: (ref, args) => client.mutation(ref as never, args as never),
    query: (ref, args) => client.query(ref as never, args as never),
  };
  const authenticate = createAccountAuthenticator(config);
  cachedHandler = createAccountApi({
    config,
    authenticate: (request): Promise<AccountPrincipal> => authenticate(request),
    accounts: createAccountGateway(caller, config.workerSecret),
    teams: createConvexTeamsService(caller, config.workerSecret),
  });
  cachedKey = key;
  return cachedHandler;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return await handlerFor(env)(request);
    } catch (error) {
      // Configuration errors are the only ones that get here. Keep the message generic.
      console.error("Sparky account worker is not configured", error instanceof Error ? error.name : "unknown");
      return new Response(JSON.stringify({ error: "service_unavailable" }), {
        status: 503,
        headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
      });
    }
  },
};
