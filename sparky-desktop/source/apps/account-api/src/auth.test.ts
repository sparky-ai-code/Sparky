import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from "jose";
import { describe, expect, it } from "vite-plus/test";

import { AccountAuthenticationError, createAccountAuthenticator } from "./auth.ts";
import type { AccountApiConfig } from "./config.ts";

const config: AccountApiConfig = {
  authJwksUrl: "https://example.invalid/jwks",
  authIssuer: "https://clerk.example.test",
  authAudience: "sparky-relay",
  convexUrl: "https://example.convex.cloud",
  workerSecret: "unused",
  corsOrigin: "*",
};

async function setup() {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  const authenticate = createAccountAuthenticator(config, {
    keyResolver: createLocalJWKSet({ keys: [jwk] }),
  });
  const sign = (
    claims: Record<string, unknown>,
    overrides: { iss?: string; aud?: string; key?: CryptoKey } = {},
  ) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setSubject("user_123")
      .setIssuer(overrides.iss ?? config.authIssuer)
      .setAudience(overrides.aud ?? "sparky-relay")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(overrides.key ?? privateKey);
  const request = (token?: string) =>
    new Request(
      "http://localhost/v1/teams",
      token ? { headers: { authorization: `Bearer ${token}` } } : {},
    );
  return { authenticate, sign, request };
}

describe("account authenticator", () => {
  it("returns the user id and a lowercased username from the signed claim", async () => {
    const { authenticate, sign, request } = await setup();
    const principal = await authenticate(
      request(await sign({ username: "Alice_Dev", sid: "sess_1" })),
    );
    expect(principal).toMatchObject({
      userId: "user_123",
      username: "alice_dev",
      sessionId: "sess_1",
    });
  });

  it("leaves username undefined when the claim is missing (Teams then returns 403)", async () => {
    const { authenticate, sign, request } = await setup();
    expect((await authenticate(request(await sign({})))).username).toBeUndefined();
  });

  it("rejects missing, malformed, wrong-issuer, wrong-audience and forged tokens", async () => {
    const { authenticate, sign, request } = await setup();
    await expect(authenticate(request())).rejects.toBeInstanceOf(AccountAuthenticationError);
    await expect(authenticate(request("not-a-jwt"))).rejects.toBeInstanceOf(
      AccountAuthenticationError,
    );
    await expect(
      authenticate(request(await sign({}, { iss: "https://evil.test" }))),
    ).rejects.toBeInstanceOf(AccountAuthenticationError);
    await expect(
      authenticate(request(await sign({}, { aud: "someone-else" }))),
    ).rejects.toBeInstanceOf(AccountAuthenticationError);
    const other = await generateKeyPair("RS256");
    await expect(
      authenticate(request(await sign({ username: "admin" }, { key: other.privateKey }))),
    ).rejects.toBeInstanceOf(AccountAuthenticationError);
  });
});
