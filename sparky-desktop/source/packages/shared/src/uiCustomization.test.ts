import { describe, expect, it } from "vite-plus/test";

import { validateUiCustomizationSource, wrapCustomUiScript } from "./uiCustomization.ts";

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

  it("rejects JavaScript that does not compile without running it", () => {
    const problem = validateUiCustomizationSource({ css: "", js: "const = ;" });
    expect(problem).toMatch(/does not compile/u);
  });

  it("allows top-level return, matching the wrapped script", () => {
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

describe("wrapCustomUiScript", () => {
  it("runs the user code inside a try block with the Sparky helper", () => {
    const wrapped = wrapCustomUiScript("sparky.root.dataset.x = '1';");
    expect(wrapped).toContain("sparky.root.dataset.x = '1';");
    expect(wrapped).toContain("sparky.reportError(error)");
    expect(wrapped).toContain("window.__sparkyCustomUi");
  });
});
