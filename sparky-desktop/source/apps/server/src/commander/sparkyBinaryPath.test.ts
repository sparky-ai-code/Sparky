import { describe, expect, it } from "vite-plus/test";

import { resolveSparkyBinaryPath } from "./sparkyBinaryPath.ts";

describe("resolveSparkyBinaryPath", () => {
  it("prefers the instance's configured binary path", () => {
    expect(
      resolveSparkyBinaryPath({
        instanceConfig: { binaryPath: "  /opt/sparky  " },
        environment: { SPARKY_BINARY_PATH: "/env/sparky" },
      }),
    ).toBe("/opt/sparky");
  });

  it("falls back to SPARKY_BINARY_PATH, then to sparky", () => {
    expect(resolveSparkyBinaryPath({ instanceConfig: { binaryPath: "" }, environment: { SPARKY_BINARY_PATH: "/env/sparky" } })).toBe("/env/sparky");
    expect(resolveSparkyBinaryPath({ instanceConfig: undefined, environment: {} })).toBe("sparky");
  });
});
