import type { ProviderDriverKind, RuntimeMode } from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";
import { getRuntimeModeGroupLabel, getRuntimeModePresentation } from "./runtimeModePresentation";

const sparky = "sparky" as ProviderDriverKind;
const claudeCode = "claudeCode" as ProviderDriverKind;

describe("runtime mode presentation", () => {
  it("keeps Sparky's access labels for the Sparky provider", () => {
    expect(getRuntimeModeGroupLabel(sparky)).toBe("Access");
    expect(getRuntimeModePresentation("approval-required", sparky)).toMatchObject({
      label: "Supervised",
    });
  });

  it("shows Claude Code permission mode names and native descriptions", () => {
    expect(getRuntimeModeGroupLabel(claudeCode)).toBe("Permissions");
    expect(getRuntimeModePresentation("approval-required", claudeCode)).toMatchObject({
      label: "Default",
      description: "Use Claude Code's default permission prompts.",
    });
    expect(getRuntimeModePresentation("auto-accept-edits", claudeCode)).toMatchObject({
      label: "Accept edits",
    });
    expect(getRuntimeModePresentation("full-access", claudeCode)).toMatchObject({
      label: "Bypass permissions",
      confirmation: expect.stringContaining("Enable Bypass permissions?"),
    });
  });
});
