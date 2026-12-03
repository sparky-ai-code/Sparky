import { describe, expect, it } from "vitest";

import { loadRepoEnv, resolvePublicConfig } from "./public-config.ts";

describe("public config", () => {
  it("resolves the account API URL from canonical and Vite names", () => {
    expect(resolvePublicConfig({ VITE_ACCOUNT_API_URL: " https://account.example.test " })).toEqual(
      { accountApiUrl: "https://account.example.test" },
    );
  });

  it("projects the account API URL to both canonical and Vite names", () => {
    const env = loadRepoEnv({
      baseEnv: { T3CODE_ACCOUNT_API_URL: "https://account.example.test" },
      repoRoot: "/nonexistent-repo-root",
    });
    expect(env.T3CODE_ACCOUNT_API_URL).toBe("https://account.example.test");
    expect(env.VITE_ACCOUNT_API_URL).toBe("https://account.example.test");
  });
});
