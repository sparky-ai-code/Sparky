import { describe, expect, it } from "vite-plus/test";

import { validateUiCustomizationSource } from "./uiCustomizationSource.ts";

describe("validateUiCustomizationSource", () => {
  it("accepts empty and valid sources", () => {
    expect(validateUiCustomizationSource({ css: "", js: "" })).toBeNull();
    expect(
      validateUiCustomizationSource({
        css: "body { color: red; }",
        js: "sparky.onCleanup(() => {});",
      }),
    ).toBeNull();
  });

  it("rejects JavaScript that does not compile", () => {
    expect(validateUiCustomizationSource({ css: "", js: "const = ;" })).toMatch(
      /does not compile/u,
    );
  });

  it("rejects source that breaks the wrapper, because the browser compiles the same text", () => {
    // A stray closing brace leaves the wrapper unbalanced when parsed as a classic script.
    expect(validateUiCustomizationSource({ css: "", js: "}" })).toMatch(/does not compile/u);
  });

  it("allows return at the top level of the user code", () => {
    expect(validateUiCustomizationSource({ css: "", js: "if (sparky) return;" })).toBeNull();
  });

  it("rejects oversized CSS and JavaScript", () => {
    expect(validateUiCustomizationSource({ css: "a".repeat(100_001), js: "" })).toMatch(
      /CSS is too large/u,
    );
    expect(validateUiCustomizationSource({ css: "", js: "a".repeat(200_001) })).toMatch(
      /JavaScript is too large/u,
    );
  });
});
