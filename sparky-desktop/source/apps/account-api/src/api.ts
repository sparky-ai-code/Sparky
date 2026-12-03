import { AccountAuthenticationError, type AccountPrincipal } from "./auth.ts";
import { RequestValidationError, parseJsonObject, type AccountGateway } from "./account.ts";
import type { AccountApiConfig } from "./config.ts";
import { createTeamsRouter } from "./teams/routes.ts";
import { TeamsError, type TeamsService } from "./teams/types.ts";

export interface AccountApiDeps {
  readonly config: AccountApiConfig;
  readonly authenticate: (request: Request) => Promise<AccountPrincipal>;
  readonly accounts: AccountGateway;
  readonly teams: TeamsService;
}

/**
 * HTTP surface of the Sparky account worker. No state lives here: every read
 * and write goes to Convex through the gateways in `deps`.
 */
export function createAccountApi(deps: AccountApiDeps): (request: Request) => Promise<Response> {
  const teamsRouter = createTeamsRouter(deps.teams);
  const corsHeaders = {
    "access-control-allow-origin": deps.config.corsOrigin,
    "access-control-allow-headers": "authorization, content-type",
    "access-control-allow-methods": "GET, PATCH, POST, PUT, DELETE, OPTIONS",
    "cache-control": "no-store",
  };

  return async (request) => {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return json(null, 204, corsHeaders);
    if (request.method === "GET" && url.pathname === "/healthz") return json({ ok: true }, 200, corsHeaders);

    try {
      const body = await readBody(request);
      const principal = await deps.authenticate(request);

      if (request.method === "GET" && url.pathname === "/v1/account") {
        return json(await deps.accounts.snapshot(principal), 200, corsHeaders);
      }
      if (request.method === "PATCH" && url.pathname === "/v1/account/profile") {
        return json(await deps.accounts.updateProfile(principal, body), 200, corsHeaders);
      }
      if (request.method === "POST" && url.pathname === "/v1/account/devices") {
        return json(await deps.accounts.upsertDevice(principal, body), 200, corsHeaders);
      }
      if (request.method === "POST" && url.pathname === "/v1/account/usage-events") {
        const result = await deps.accounts.recordUsageEvent(principal, body);
        return json(result, result.accepted ? 201 : 200, corsHeaders);
      }

      const teams = await teamsRouter({
        method: request.method,
        path: url.pathname,
        query: url.searchParams,
        body,
        principal,
        signal: request.signal,
      });
      if (teams) return json(teams.body, teams.status, corsHeaders);

      return json({ error: "not_found" }, 404, corsHeaders);
    } catch (error) {
      if (error instanceof AccountAuthenticationError) {
        return json({ error: "unauthorized" }, 401, corsHeaders);
      }
      if (error instanceof RequestValidationError) {
        return json({ error: "invalid_request", message: error.message }, 400, corsHeaders);
      }
      if (error instanceof TeamsError) {
        return json({ error: error.code, message: error.message }, error.status, corsHeaders);
      }
      // Never serialize the cause: it can contain provider or deployment details.
      console.error("Sparky account worker request failed", { method: request.method, path: url.pathname });
      return json({ error: "internal_error" }, 500, corsHeaders);
    }
  };
}

async function readBody(request: Request): Promise<string> {
  if (request.method === "GET" || request.method === "HEAD") return "";
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > 256 * 1024) throw new RequestValidationError("Request body is too large.");
  const text = await request.text();
  if (text.length > 256 * 1024) throw new RequestValidationError("Request body is too large.");
  // Fail early on malformed JSON for the routes that expect an object.
  if (text.trim()) parseJsonObject(text);
  return text;
}

function json(value: unknown, status: number, headers: Record<string, string>): Response {
  const body = value === null || status === 204 ? null : JSON.stringify(value);
  return new Response(body, {
    status,
    headers: { ...headers, "content-type": "application/json; charset=utf-8" },
  });
}
