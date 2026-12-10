import { describe, expect, it } from "vite-plus/test";

import { wrapCustomUiScript } from "./uiCustomization.ts";

describe("wrapCustomUiScript", () => {
  it("runs the user code in its own function inside a try block with the Sparky helper", () => {
    const wrapped = wrapCustomUiScript("sparky.root.dataset.x = '1';");
    expect(wrapped).toContain("sparky.root.dataset.x = '1';");
    expect(wrapped).toContain("sparky.reportError(error)");
    expect(wrapped).toContain("window.__sparkyCustomUi");
  });
});
