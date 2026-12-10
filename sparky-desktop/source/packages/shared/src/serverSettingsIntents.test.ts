import {
  DEFAULT_SERVER_SETTINGS,
  type McpServerConfig,
  type ServerSettings,
  type UiCustomization,
} from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";

import { applyServerSettingsPatch } from "./serverSettings.ts";

const server = (id: string, name: string, enabled = true): McpServerConfig => ({
  id,
  name,
  transport: "http",
  url: `https://${name}.example.com/mcp`,
  command: "",
  args: [],
  authorizationToken: "",
  authorizationTokenRedacted: false,
  enabled,
});

// Decoded settings always carry every customization field; fill the library defaults in
// so these fixtures match that shape.
const settingsWith = (
  overrides: Partial<Omit<ServerSettings, "uiCustomization">> & {
    readonly uiCustomization?: Partial<UiCustomization>;
  } = {},
): ServerSettings => {
  const { uiCustomization, ...rest } = overrides;
  return {
    ...DEFAULT_SERVER_SETTINGS,
    ...rest,
    uiCustomization: { ...DEFAULT_SERVER_SETTINGS.uiCustomization, ...uiCustomization },
  };
};

describe("UI customization intents", () => {
  const base = settingsWith({
    uiCustomization: {
      css: "a{}",
      js: "run();",
      jsApproved: true,
      revision: 3,
      previousCss: "",
      previousJs: "",
    },
  });

  it("undo restores the previous revision and bumps the revision", () => {
    const edited = settingsWith({
      uiCustomization: {
        css: "b{}",
        js: "run();",
        jsApproved: true,
        revision: 4,
        previousCss: "a{}",
        previousJs: "run();",
      },
    });
    const next = applyServerSettingsPatch(edited, { uiCustomization: { action: "undo" } });
    expect(next.uiCustomization).toMatchObject({ css: "a{}", js: "run();", revision: 5 });
  });

  it("undo that changes the JavaScript requires approval again", () => {
    const edited = settingsWith({
      uiCustomization: {
        css: "",
        js: "new();",
        jsApproved: true,
        revision: 4,
        previousCss: "",
        previousJs: "old();",
      },
    });
    const next = applyServerSettingsPatch(edited, { uiCustomization: { action: "undo" } });
    expect(next.uiCustomization).toMatchObject({ js: "old();", jsApproved: false });
  });

  it("remove clears CSS and JavaScript and revokes approval", () => {
    const next = applyServerSettingsPatch(base, { uiCustomization: { action: "remove" } });
    expect(next.uiCustomization).toMatchObject({ css: "", js: "", jsApproved: false, revision: 4 });
  });

  it("approval applies only to the revision the user reviewed", () => {
    const unapproved = settingsWith({
      uiCustomization: {
        css: "",
        js: "run();",
        jsApproved: false,
        revision: 5,
        previousCss: "",
        previousJs: "",
      },
    });
    const approved = applyServerSettingsPatch(unapproved, {
      uiCustomization: { approveRevision: 5 },
    });
    expect(approved.uiCustomization.jsApproved).toBe(true);

    const stale = applyServerSettingsPatch(unapproved, { uiCustomization: { approveRevision: 4 } });
    expect(stale.uiCustomization.jsApproved).toBe(false);
  });

  it("intents are not stored as settings fields", () => {
    const next = applyServerSettingsPatch(base, { uiCustomization: { action: "remove" } });
    expect(next.uiCustomization).not.toHaveProperty("action");
    expect(next.uiCustomization).not.toHaveProperty("approveRevision");
  });
});

describe("MCP server intents", () => {
  it("toggling one server keeps a server added after the client last rendered", () => {
    // The client saw [A]; B was added by the agent before this toggle reached the server.
    const latest = settingsWith({ mcpServers: [server("a", "alpha", false), server("b", "beta")] });
    const next = applyServerSettingsPatch(latest, { mcpServerEnabled: { id: "a", enabled: true } });
    expect(next.mcpServers.map((s) => [s.id, s.enabled])).toEqual([
      ["a", true],
      ["b", true],
    ]);
  });

  it("removing one server keeps the others", () => {
    const latest = settingsWith({ mcpServers: [server("a", "alpha"), server("b", "beta")] });
    const next = applyServerSettingsPatch(latest, { mcpServerRemove: "a" });
    expect(next.mcpServers.map((s) => s.id)).toEqual(["b"]);
  });

  it("adding ignores a name that is already taken", () => {
    const latest = settingsWith({ mcpServers: [server("a", "Alpha")] });
    const next = applyServerSettingsPatch(latest, { mcpServerAdd: server("c", "alpha") });
    expect(next.mcpServers.map((s) => s.id)).toEqual(["a"]);
  });

  it("adding keeps servers that already exist", () => {
    const latest = settingsWith({ mcpServers: [server("a", "alpha")] });
    const next = applyServerSettingsPatch(latest, { mcpServerAdd: server("c", "gamma") });
    expect(next.mcpServers.map((s) => s.id)).toEqual(["a", "c"]);
  });

  it("intent fields are not stored in settings", () => {
    const next = applyServerSettingsPatch(settingsWith(), {
      mcpServerEnabled: { id: "a", enabled: true },
    });
    expect(next).not.toHaveProperty("mcpServerEnabled");
  });
});
