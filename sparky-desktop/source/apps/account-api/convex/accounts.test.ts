import { convexTest } from "convex-test";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import schema from "./schema.js";
import { createAccountGateway } from "../src/account.ts";
import type { ConvexCaller } from "../src/teams/convexTeamsService.ts";

const SECRET = "test-worker-secret";
const t = convexTest(schema, import.meta.glob("./**/*.ts"));
const caller: ConvexCaller = {
  mutation: (ref, args) => t.mutation(ref as never, args as never),
  query: (ref, args) => t.query(ref as never, args as never),
};
const accounts = createAccountGateway(caller, SECRET);
const principal = {
  userId: "user_a",
  username: "alice",
  sessionId: "sess_1",
  issuedAt: new Date(1_000_000),
  expiresAt: new Date(2_000_000),
};

beforeAll(() => {
  process.env.WORKER_SHARED_SECRET = SECRET;
});
afterAll(() => {
  delete process.env.WORKER_SHARED_SECRET;
});

const usage = (eventId: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    eventId,
    model: "claude-sonnet-5-5",
    provider: "Claude",
    occurredAt: new Date().toISOString(),
    threadId: "thread_1",
    inputTokens: 100,
    outputTokens: 50,
    totalTokens: 150,
    costUsd: 0.25,
    ...extra,
  });

describe("account snapshot", () => {
  it("creates the account on first read and records the session", async () => {
    const snapshot = (await accounts.snapshot(principal)) as Record<string, any>;
    expect(snapshot.profile).toMatchObject({ userId: "user_a", displayName: null, avatarUrl: null });
    expect(snapshot.stats.totalTurns).toBe(0);
    expect(snapshot.stats.totalCostUsd).toBe("0.00000000");
    expect(snapshot.sessions).toEqual([
      expect.objectContaining({ sessionId: "sess_1", issuedAt: new Date(1_000_000).toISOString() }),
    ]);
  });

  it("keeps stored profile fields when a profile update omits them", async () => {
    await accounts.updateProfile(
      principal,
      JSON.stringify({ displayName: "Alice", avatarUrl: "https://example.com/a.png" }),
    );
    const after = (await accounts.updateProfile(principal, JSON.stringify({ displayName: null }))) as Record<string, any>;
    expect(after.profile).toMatchObject({ displayName: "Alice", avatarUrl: "https://example.com/a.png" });
  });

  it("rejects non-HTTPS avatars", async () => {
    await expect(
      accounts.updateProfile(principal, JSON.stringify({ avatarUrl: "http://x.test/a.png" })),
    ).rejects.toThrow(/HTTPS/);
  });
});

describe("devices", () => {
  it("upserts by device id and keeps optional fields that were not sent", async () => {
    await accounts.upsertDevice(principal, JSON.stringify({ deviceId: "dev_1", label: "Desk", platform: "win32" }));
    const snapshot = (await accounts.upsertDevice(
      principal,
      JSON.stringify({ deviceId: "dev_1", appVersion: "1.2.3" }),
    )) as Record<string, any>;
    const devices = snapshot.devices as Array<Record<string, any>>;
    expect(devices).toHaveLength(1);
    expect(devices[0]).toMatchObject({
      deviceId: "dev_1",
      label: "Desk",
      platform: "win32",
      appVersion: "1.2.3",
      deviceType: "unknown",
    });
  });
});

describe("usage events", () => {
  it("accepts a new event once and reports duplicates as not accepted", async () => {
    expect(await accounts.recordUsageEvent(principal, usage("evt-1"))).toEqual({ accepted: true });
    expect(await accounts.recordUsageEvent(principal, usage("evt-1"))).toEqual({ accepted: false });
  });

  it("rolls totals up, counts distinct threads once, and reports the top model", async () => {
    await accounts.recordUsageEvent(principal, usage("evt-2", { threadId: "thread_1", inputTokens: 1 }));
    await accounts.recordUsageEvent(
      principal,
      usage("evt-3", { threadId: "thread_2", model: "gpt-5", provider: "ChatGPT" }),
    );
    const snapshot = (await accounts.snapshot(principal)) as Record<string, any>;
    expect(snapshot.stats).toMatchObject({
      totalTurns: 3,
      totalThreads: 2,
      totalTokens: 450,
      totalInputTokens: 201,
      totalCostUsd: "0.75000000",
      mostUsedModel: "claude-sonnet-5-5",
      mostUsedProvider: "Claude",
    });
    expect(snapshot.stats.lastActiveAt).not.toBeNull();
  });

  it("rejects a negative cost instead of recording it", async () => {
    await expect(
      accounts.recordUsageEvent(principal, usage("evt-neg", { costUsd: -3, threadId: undefined })),
    ).rejects.toThrow(/non-negative/);
    const snapshot = (await accounts.snapshot(principal)) as Record<string, any>;
    expect(snapshot.stats.totalCostUsd).toBe("0.75000000");
  });

  it("keeps accounts isolated from each other", async () => {
    const snapshot = (await accounts.snapshot({ userId: "user_b", username: "bob" })) as Record<string, any>;
    expect(snapshot.stats.totalTurns).toBe(0);
  });
});
