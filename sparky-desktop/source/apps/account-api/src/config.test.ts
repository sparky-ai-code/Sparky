import { describe, expect, it } from "vite-plus/test";

import { readAccountApiConfig, type AccountWorkerEnv } from "./config.ts";

const base: AccountWorkerEnv = {
  CLERK_ISSUER: "https://clerk.example.test/",
  CONVEX_URL: "https://example-123.convex.cloud/",
  WORKER_SHARED_SECRET: "s3cret",
};

function without(key: keyof AccountWorkerEnv): AccountWorkerEnv {
  const copy: AccountWorkerEnv = { ...base };
  delete (copy as Record<string, unknown>)[key];
  return copy;
}

describe("account worker configuration", () => {
  it("derives the JWKS URL from the issuer and normalizes trailing slashes", () => {
    const config = readAccountApiConfig(base);
    expect(config.authJwksUrl).toBe("https://clerk.example.test/.well-known/jwks.json");
    expect(config.convexUrl).toBe("https://example-123.convex.cloud");
    expect(config.corsOrigin).toBe("*");
    expect(config.authAudience).toBeNull();
  });

  it("requires the Convex URL, the worker secret and the issuer, and names the missing one", () => {
    expect(() => readAccountApiConfig(without("CONVEX_URL"))).toThrow(/CONVEX_URL/);
    expect(() => readAccountApiConfig({ ...base, WORKER_SHARED_SECRET: " " })).toThrow(/WORKER_SHARED_SECRET/);
    expect(() => readAccountApiConfig(without("CLERK_ISSUER"))).toThrow(/CLERK_ISSUER/);
  });

});
