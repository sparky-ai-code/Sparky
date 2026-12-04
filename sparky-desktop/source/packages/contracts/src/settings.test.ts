import { describe, expect, it } from "vite-plus/test";
import * as Schema from "effect/Schema";

import { ProviderInstanceId } from "./providerInstance.ts";
import {
  ClientSettingsSchema,
  LeaderSettableSetting,
  ClientSettingsPatch,
  DEFAULT_SERVER_SETTINGS,
  ServerSettings,
  ServerSettingsPatch,
} from "./settings.ts";

const decodeClientSettings = Schema.decodeUnknownSync(ClientSettingsSchema);
const decodeClientSettingsPatch = Schema.decodeUnknownSync(ClientSettingsPatch);
const decodeServerSettings = Schema.decodeUnknownSync(ServerSettings);
const decodeServerSettingsPatch = Schema.decodeUnknownSync(ServerSettingsPatch);
const encodeServerSettings = Schema.encodeSync(ServerSettings);

describe("ClientSettings interface language", () => {
  it("defaults existing settings to English and accepts only the supported languages", () => {
    expect(decodeClientSettings({}).language).toBe("en");
    expect(decodeClientSettingsPatch({ language: "ar" }).language).toBe("ar");
    expect(decodeClientSettingsPatch({ language: "es" }).language).toBe("es");
    expect(() => decodeClientSettingsPatch({ language: "fr" })).toThrow();
  });
});

describe("ClientSettings leader", () => {
  const leader = {
    id: "leader-1",
    name: "Leader",
    mascotId: "cat",
    thread: { environmentId: "env-1", threadId: "thread-1" },
    modelSelection: null,
    lastReorganizedAt: null,
  };

  it("defaults the leader on with no configured leaders", () => {
    const settings = decodeClientSettings({});
    expect(settings.leaderEnabled).toBe(true);
    expect(settings.leaders).toEqual([]);
  });

  it("accepts several configured leaders in a patch", () => {
    const patch = decodeClientSettingsPatch({
      leaders: [leader, { ...leader, id: "leader-2", name: "Writer", mascotId: "book" }],
    });
    expect(patch.leaders).toHaveLength(2);
    expect(patch.leaders?.[1]).toMatchObject({ id: "leader-2", name: "Writer", mascotId: "book" });
  });

  it("rejects a leader with a malformed thread reference", () => {
    expect(() =>
      decodeClientSettingsPatch({
        leaders: [{ ...leader, thread: { environmentId: "env-1" } }],
      }),
    ).toThrow();
  });
});

describe("ClientSettings word wrap", () => {
  it("defaults word wrap on", () => {
    expect(decodeClientSettings({}).wordWrap).toBe(true);
  });

  it("ignores obsolete wrapping preferences", () => {
    const decoded = decodeClientSettings({
      chatWordWrap: false,
      diffWordWrap: false,
    });

    expect(decoded.wordWrap).toBe(true);
    expect(decoded).not.toHaveProperty("chatWordWrap");
    expect(decoded).not.toHaveProperty("diffWordWrap");
  });
});

describe("ClientSettings browser profile persistence", () => {
  it("enables persistent sessions by default for existing installations", () => {
    expect(decodeClientSettings({}).persistentBrowserProfileEnabled).toBe(true);
  });

  it("decodes temporary browser preference and persists updates", () => {
    expect(
      decodeClientSettings({ persistentBrowserProfileEnabled: false })
        .persistentBrowserProfileEnabled,
    ).toBe(false);
    expect(
      decodeClientSettingsPatch({ persistentBrowserProfileEnabled: false })
        .persistentBrowserProfileEnabled,
    ).toBe(false);
  });
});

describe("ClientSettings focus mode", () => {
  it("defaults focus mode off for existing settings", () => {
    expect(decodeClientSettings({}).focusMode).toBe(false);
  });

  it("accepts focus mode patches", () => {
    expect(decodeClientSettings({ focusMode: true }).focusMode).toBe(true);
  });
});

describe("ClientSettings sidebar grouping", () => {
  it("accepts grouped-by-project patches", () => {
    expect(
      decodeClientSettingsPatch({ sidebarThreadsGroupedByProject: true })
        .sidebarThreadsGroupedByProject,
    ).toBe(true);
  });
});

describe("ClientSettings sidebar layout", () => {
  it("defaults to the focused (horizontal) layout", () => {
    expect(decodeClientSettings({}).sidebarLayout).toBe("horizontal");
  });

  it("accepts horizontal layout patches and rejects unknown layouts", () => {
    expect(decodeClientSettingsPatch({ sidebarLayout: "horizontal" }).sidebarLayout).toBe(
      "horizontal",
    );
    expect(() => decodeClientSettingsPatch({ sidebarLayout: "grid" })).toThrow();
  });
});

describe("ClientSettings streaming text animation", () => {
  it("defaults legacy settings to fade and lift", () => {
    expect(decodeClientSettings({}).streamingTextAnimation).toBe("lift");
  });

  it("accepts both user-selectable animation modes", () => {
    expect(decodeClientSettings({ streamingTextAnimation: "lift" }).streamingTextAnimation).toBe(
      "lift",
    );
    expect(decodeClientSettings({ streamingTextAnimation: "words" }).streamingTextAnimation).toBe(
      "words",
    );
  });
});

describe("ClientSettings model selector style", () => {
  it("defaults legacy settings to the compact menu", () => {
    expect(decodeClientSettings({}).modelSelectorStyle).toBe("menu");
  });

  it("accepts both model selector modes", () => {
    expect(decodeClientSettings({ modelSelectorStyle: "menu" }).modelSelectorStyle).toBe("menu");
    expect(decodeClientSettings({ modelSelectorStyle: "slider" }).modelSelectorStyle).toBe(
      "slider",
    );
  });
});

describe("ClientSettings pull request review preferences", () => {
  it("provides defaults for review model, focus, and effort", () => {
    const settings = decodeClientSettings({});
    expect(settings.pullRequestReviewModelSelection).toBeNull();
    expect(settings.pullRequestReviewFocus).toBe("all");
    expect(settings.pullRequestReviewEffort).toBe("thorough");
  });

  it("accepts configurable review model, focus, and effort values", () => {
    const modelSelection = {
      instanceId: ProviderInstanceId.make("sparky_review"),
      model: "openai/gpt-4o-mini",
    };
    const decoded = decodeClientSettings({
      pullRequestReviewModelSelection: modelSelection,
      pullRequestReviewFocus: "security",
      pullRequestReviewEffort: "deep",
    });
    const patch = decodeClientSettingsPatch({
      pullRequestReviewModelSelection: modelSelection,
      pullRequestReviewFocus: "security",
      pullRequestReviewEffort: "deep",
    });

    expect(decoded.pullRequestReviewModelSelection).toMatchObject(modelSelection);
    expect(decoded.pullRequestReviewFocus).toBe("security");
    expect(decoded.pullRequestReviewEffort).toBe("deep");
    expect(patch.pullRequestReviewFocus).toBe("security");
    expect(patch.pullRequestReviewEffort).toBe("deep");
  });
});

describe("ServerSettings.providerInstances (slice-2 invariant)", () => {
  it("defaults to an empty record so legacy configs without the key still decode", () => {
    expect(DEFAULT_SERVER_SETTINGS.providerInstances).toEqual({});
  });

  it("decodes a fully empty config (legacy on-disk shape) without complaint", () => {
    const decoded = decodeServerSettings({});
    expect(decoded.providerInstances).toEqual({});
    // Legacy `providers` struct is still hydrated with its per-driver defaults
    // so existing call sites keep working through the migration.
    expect(decoded.providers.codex.enabled).toBe(true);
  });

  it("decodes a multi-instance map mixing first-party and fork drivers", () => {
    const decoded = decodeServerSettings({
      providerInstances: {
        codex_personal: {
          driver: "codex",
          displayName: "Codex (personal)",
          config: { homePath: "~/.codex_personal" },
        },
        codex_work: {
          driver: "codex",
          config: { homePath: "~/.codex_work" },
        },
        ollama_local: {
          driver: "ollama",
          displayName: "Ollama (local)",
          config: { endpoint: "http://localhost:11434" },
        },
      },
    });
    const personalId = ProviderInstanceId.make("codex_personal");
    const workId = ProviderInstanceId.make("codex_work");
    const ollamaId = ProviderInstanceId.make("ollama_local");

    expect(decoded.providerInstances[personalId]?.driver).toBe("codex");
    expect(decoded.providerInstances[workId]?.config).toEqual({ homePath: "~/.codex_work" });
    // Critical: a config naming a driver this build does not know about
    // (`ollama` is not in `ProviderDriverKind`) must round-trip without loss.
    // The runtime handles "driver not installed" — the schema must not.
    expect(decoded.providerInstances[ollamaId]?.driver).toBe("ollama");
    expect(decoded.providerInstances[ollamaId]?.config).toEqual({
      endpoint: "http://localhost:11434",
    });
  });

  it("rejects instance keys that violate the slug pattern", () => {
    expect(() =>
      decodeServerSettings({
        providerInstances: { "1bad": { driver: "codex" } },
      }),
    ).toThrow();
  });
});

describe("ServerSettings worktree defaults", () => {
  it("defaults start-from-origin on for legacy configs", () => {
    expect(decodeServerSettings({}).newWorktreesStartFromOrigin).toBe(true);
  });

  it("accepts start-from-origin updates", () => {
    expect(
      decodeServerSettingsPatch({ newWorktreesStartFromOrigin: false }).newWorktreesStartFromOrigin,
    ).toBe(false);
  });
});

describe("ServerSettingsPatch.providerInstances", () => {
  it("treats providerInstances as an optional whole-map replacement", () => {
    const patch = decodeServerSettingsPatch({});
    expect(patch.providerInstances).toBeUndefined();

    const replacement = decodeServerSettingsPatch({
      providerInstances: {
        codex_personal: { driver: "codex", config: { homePath: "~/.codex" } },
      },
    });
    expect(replacement.providerInstances).toBeDefined();
    expect(replacement.providerInstances?.[ProviderInstanceId.make("codex_personal")]?.driver).toBe(
      "codex",
    );
  });

  it("preserves a fork-defined driver entry through patch decoding", () => {
    const patch = decodeServerSettingsPatch({
      providerInstances: {
        ollama_local: {
          driver: "ollama",
          config: { endpoint: "http://localhost:11434" },
        },
      },
    });
    const ollamaId = ProviderInstanceId.make("ollama_local");
    expect(patch.providerInstances?.[ollamaId]?.driver).toBe("ollama");
  });
});

describe("ServerSettingsPatch string normalization", () => {
  it("trims string settings while decoding patches", () => {
    const patch = decodeServerSettingsPatch({
      addProjectBaseDirectory: "  ~/Development  ",
      textGenerationModelSelection: { model: "  gpt-5.4-mini  " },
      observability: {
        otlpTracesUrl: "  http://localhost:4318/v1/traces  ",
      },
      providers: {
        codex: {
          binaryPath: "  /opt/homebrew/bin/codex  ",
          homePath: "  ~/.codex  ",
          launchArgs: "  --strict-config --enable foo  ",
        },
      },
      providerInstances: {
        codex_personal: {
          driver: "  codex  ",
          displayName: "  Codex Personal  ",
          config: { homePath: "  ~/.codex-personal  " },
        },
      },
    });

    expect(patch.addProjectBaseDirectory).toBe("~/Development");
    expect(patch.textGenerationModelSelection?.model).toBe("gpt-5.4-mini");
    expect(patch.observability?.otlpTracesUrl).toBe("http://localhost:4318/v1/traces");
    expect(patch.providers?.codex?.binaryPath).toBe("/opt/homebrew/bin/codex");
    expect(patch.providers?.codex?.homePath).toBe("~/.codex");
    expect(patch.providers?.codex?.launchArgs).toBe("--strict-config --enable foo");
    expect(patch.providerInstances?.[ProviderInstanceId.make("codex_personal")]?.driver).toBe(
      "codex",
    );
    expect(patch.providerInstances?.[ProviderInstanceId.make("codex_personal")]?.displayName).toBe(
      "Codex Personal",
    );
    expect(patch.providerInstances?.[ProviderInstanceId.make("codex_personal")]?.config).toEqual({
      homePath: "  ~/.codex-personal  ",
    });
  });

  it("trims encoded server settings values before validation", () => {
    const defaultSettings = decodeServerSettings({});
    const encoded = encodeServerSettings({
      ...defaultSettings,
      addProjectBaseDirectory: "  ~/Development  ",
      providers: {
        ...defaultSettings.providers,
        codex: {
          ...defaultSettings.providers.codex,
          binaryPath: "  /opt/homebrew/bin/codex  ",
          launchArgs: "  --strict-config  ",
        },
      },
    });

    expect(encoded.addProjectBaseDirectory).toBe("~/Development");
    expect(encoded.providers?.codex?.binaryPath).toBe("/opt/homebrew/bin/codex");
    expect(encoded.providers?.codex?.launchArgs).toBe("--strict-config");
  });
});

describe("ServerSettings computer use", () => {
  it("defaults computer use to disabled with safe instructions and cursor theme values", () => {
    expect(decodeServerSettings({}).computerUse).toEqual({
      enabled: false,
      customInstructions: "",
      cursorThemeId: "cua.default",
    });
  });

  it("accepts nested computer-use setting patches and trims text values", () => {
    expect(
      decodeServerSettingsPatch({
        computerUse: {
          enabled: true,
          customInstructions: "  Ask before submitting forms.  ",
          cursorThemeId: "  custom.cursor  ",
        },
      }),
    ).toEqual({
      computerUse: {
        enabled: true,
        customInstructions: "Ask before submitting forms.",
        cursorThemeId: "custom.cursor",
      },
    });
  });
});

describe("LeaderSettableSetting", () => {
  it("only lets a leader switch plain UI behavior settings", () => {
    const decode = Schema.decodeUnknownSync(LeaderSettableSetting);
    expect(decode("wordWrap")).toBe("wordWrap");
    expect(decode("autoScrollThreads")).toBe("autoScrollThreads");
    expect(() => decode("persistentBrowserProfileEnabled")).toThrow();
    expect(() => decode("providers")).toThrow();
  });
});
