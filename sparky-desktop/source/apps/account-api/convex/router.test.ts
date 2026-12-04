import { convexTest } from "convex-test";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import schema from "./schema.js";
import { createAccountApi } from "../src/api.ts";
import { createAccountGateway } from "../src/account.ts";
import { AccountAuthenticationError, type AccountPrincipal } from "../src/auth.ts";
import type { AccountApiConfig } from "../src/config.ts";
import { createConvexTeamsService, type ConvexCaller } from "../src/teams/convexTeamsService.ts";

const SECRET = "test-worker-secret";
const t = convexTest(schema, import.meta.glob("./**/*.ts"));
const caller: ConvexCaller = {
  mutation: (ref, args) => t.mutation(ref as never, args as never),
  query: (ref, args) => t.query(ref as never, args as never),
};

const config: AccountApiConfig = {
  authJwksUrl: "https://clerk.example.test/.well-known/jwks.json",
  authIssuer: "https://clerk.example.test",
  authAudience: "sparky-relay",
  convexUrl: "https://example.convex.cloud",
  workerSecret: SECRET,
  corsOrigin: "*",
};

// Token strings map to principals, so these tests cover routing and validation
// without a Clerk JWKS. Signature checks live in src/auth.test.ts.
const people: Record<string, AccountPrincipal> = {
  "token-alice": { userId: "user_alice", username: "alice", sessionId: "sess_a" },
  "token-bob": { userId: "user_bob", username: "bob", sessionId: "sess_b" },
  "token-nameless": { userId: "user_nameless" },
};
const authenticate = async (request: Request): Promise<AccountPrincipal> => {
  const token = (request.headers.get("authorization") ?? "").replace(/^Bearer /u, "");
  const principal = people[token];
  if (!principal) throw new AccountAuthenticationError();
  return principal;
};

const handle = createAccountApi({
  config,
  authenticate,
  accounts: createAccountGateway(caller, SECRET),
  teams: createConvexTeamsService(caller, SECRET),
});

const call = (method: string, path: string, token: string | null, body?: unknown) =>
  handle(
    new Request(`https://worker.test${path}`, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
    }),
  );

beforeAll(() => {
  process.env.WORKER_SHARED_SECRET = SECRET;
});
afterAll(() => {
  delete process.env.WORKER_SHARED_SECRET;
});

describe("account worker HTTP surface", () => {
  it("answers health and CORS preflight without a token", async () => {
    expect((await call("GET", "/healthz", null)).status).toBe(200);
    const preflight = await call("OPTIONS", "/v1/teams", null);
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("requires a valid session for every data route", async () => {
    expect((await call("GET", "/v1/account", null)).status).toBe(401);
    expect((await call("GET", "/v1/teams", "token-forged")).status).toBe(401);
  });

  it("serves the account snapshot and profile updates", async () => {
    const snapshot = await call("GET", "/v1/account", "token-alice");
    expect(snapshot.status).toBe(200);
    expect(((await snapshot.json()) as { profile: { userId: string } }).profile.userId).toBe("user_alice");

    const patched = await call("PATCH", "/v1/account/profile", "token-alice", { displayName: "Alice A" });
    expect(((await patched.json()) as { profile: { displayName: string } }).profile.displayName).toBe("Alice A");
  });

  it("returns 201 for a new usage event and 200 for a duplicate", async () => {
    const event = {
      eventId: "http-evt-1",
      model: "claude-sonnet-5-5",
      occurredAt: new Date().toISOString(),
      totalTokens: 10,
    };
    const first = await call("POST", "/v1/account/usage-events", "token-alice", event);
    expect(first.status).toBe(201);
    expect(await first.json()).toEqual({ accepted: true });
    const again = await call("POST", "/v1/account/usage-events", "token-alice", event);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ accepted: false });
  });

  it("rejects malformed usage events and bad JSON with a 400 that names the problem", async () => {
    const response = await call("POST", "/v1/account/usage-events", "token-alice", { eventId: "x" });
    expect(response.status).toBe(400);
    expect(((await response.json()) as { message: string }).message).toMatch(/occurredAt is required/);
    const badJson = await call("POST", "/v1/account/devices", "token-alice", "not json");
    expect(badJson.status).toBe(400);
  });

  it("registers a device", async () => {
    const response = await call("POST", "/v1/account/devices", "token-alice", {
      deviceId: "dev-http",
      label: "Laptop",
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { devices: Array<{ deviceId: string }> };
    expect(body.devices.map((d) => d.deviceId)).toContain("dev-http");
  });

  it("runs the team flow over HTTP and enforces the username claim", async () => {
    const nameless = await call("GET", "/v1/teams", "token-nameless");
    expect(nameless.status).toBe(403);
    expect(((await nameless.json()) as { error: string }).error).toBe("username_required");

    const created = await call("POST", "/v1/teams", "token-alice", { name: "HTTP Team" });
    expect(created.status).toBe(201);
    const teamId = ((await created.json()) as { id: string }).id;

    const invited = await call("POST", `/v1/teams/${teamId}/invites`, "token-alice", { username: "bob" });
    const inviteId = ((await invited.json()) as { id: string }).id;
    const listing = (await (await call("GET", "/v1/teams", "token-bob")).json()) as {
      invites: Array<{ id: string }>;
    };
    expect(listing.invites.map((i) => i.id)).toEqual([inviteId]);

    const joined = await call("POST", `/v1/invites/${inviteId}/respond`, "token-bob", {
      accept: true,
      consent: { allowSparkyThreads: true },
    });
    expect(joined.status).toBe(200);

    const forbidden = await call("PATCH", `/v1/teams/${teamId}/features/thread-dispatch`, "token-bob", {
      enabled: false,
    });
    expect(forbidden.status).toBe(403);
    expect(((await forbidden.json()) as { error: string }).error).toBe("admin_required");

    const stranger = await call("GET", `/v1/teams/${teamId}`, "token-nameless");
    expect(stranger.status).toBe(403);
  });

  it("serves the invitee's change signal over HTTP: wakes on an invite, and enforces the claim", async () => {
    const before = (
      (await (await call("GET", "/v1/teams", "token-bob")).json()) as { inboxVersion: number }
    ).inboxVersion;
    const created = await call("POST", "/v1/teams", "token-alice", { name: "Signal Team" });
    const teamId = ((await created.json()) as { id: string }).id;
    const invited = await call("POST", `/v1/teams/${teamId}/invites`, "token-alice", {
      username: "bob",
    });
    expect(invited.status).toBe(201);

    const woke = await call("GET", `/v1/invites/events?after=${before}&waitMs=5000`, "token-bob");
    expect(woke.status).toBe(200);
    const { version } = (await woke.json()) as { version: number };
    expect(version).toBeGreaterThan(before);

    const quiet = await call("GET", `/v1/invites/events?after=${version}&waitMs=200`, "token-bob");
    expect(((await quiet.json()) as { version: number }).version).toBe(version);

    const nameless = await call("GET", "/v1/invites/events?after=0&waitMs=0", "token-nameless");
    expect(nameless.status).toBe(403);
    expect(((await nameless.json()) as { error: string }).error).toBe("username_required");

    const bad = await call("GET", "/v1/invites/events?after=-1&waitMs=0", "token-bob");
    expect(bad.status).toBe(400);
  });

  it("returns 404 for unknown paths and 405 for the wrong method on a teams path", async () => {
    expect((await call("GET", "/v1/unknown", "token-alice")).status).toBe(404);
    expect((await call("PUT", "/v1/teams", "token-alice", {})).status).toBe(405);
  });
});
