import { ProviderDriverKind, ProviderInstanceId, type ServerProvider } from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";
import {
  applyProviderInstanceSettings,
  deriveProviderInstanceEntries,
  isProviderInstanceModelListAvailable,
  isProviderInstancePickerReady,
  isProviderInstancePickerVisible,
  pickDefaultComposerInstance,
  resolveInheritedComposerInstanceId,
  resolveSelectableProviderInstance,
  resolveProviderDriverKindForInstanceSelection,
  selectModelPickerRailInstances,
  type ProviderInstanceEntry,
} from "./providerInstances";

function provider(input: {
  provider: ProviderDriverKind;
  instanceId: string;
  enabled?: boolean;
  availability?: ServerProvider["availability"];
  displayName?: string;
  status?: ServerProvider["status"];
  models?: ServerProvider["models"];
}): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(input.instanceId),
    driver: input.provider,
    ...(input.displayName ? { displayName: input.displayName } : {}),
    enabled: input.enabled ?? true,
    installed: true,
    version: null,
    status: input.status ?? "ready",
    ...(input.availability ? { availability: input.availability } : {}),
    auth: { status: "authenticated" },
    checkedAt: "2026-01-01T00:00:00.000Z",
    models: input.models ?? [],
    slashCommands: [],
    skills: [],
  };
}

describe("isProviderInstancePickerReady", () => {
  it("rejects a disabled instance even while its last probe status is ready", () => {
    const [entry] = deriveProviderInstanceEntries([
      provider({
        provider: ProviderDriverKind.make("codex"),
        instanceId: "codex",
        enabled: false,
      }),
    ]);

    expect(entry?.status).toBe("ready");
    expect(entry && isProviderInstancePickerReady(entry)).toBe(false);
  });

  it("accepts an enabled, available, ready instance", () => {
    const [entry] = deriveProviderInstanceEntries([
      provider({ provider: ProviderDriverKind.make("codex"), instanceId: "codex" }),
    ]);

    expect(entry && isProviderInstancePickerReady(entry)).toBe(true);
  });

  it("accepts an enabled, available instance while its model-bearing snapshot is warning", () => {
    const [entry] = deriveProviderInstanceEntries([
      provider({
        provider: ProviderDriverKind.make("sparky"),
        instanceId: "sparky",
        status: "warning",
        models: [
          {
            slug: "openai/gpt-4o-mini",
            name: "GPT-4o mini",
            isCustom: false,
            capabilities: {},
          },
        ],
      }),
    ]);

    expect(entry && isProviderInstanceModelListAvailable(entry)).toBe(true);
    expect(entry && isProviderInstancePickerReady(entry)).toBe(false);
    expect(entry && isProviderInstanceModelListAvailable({ ...entry, enabled: false })).toBe(false);
    expect(entry && isProviderInstanceModelListAvailable({ ...entry, isAvailable: false })).toBe(
      false,
    );
  });
});

describe("isProviderInstancePickerVisible", () => {
  it("keeps enabled instances in the rail and removes disabled instances", () => {
    const [enabledEntry, disabledEntry] = deriveProviderInstanceEntries([
      provider({ provider: ProviderDriverKind.make("codex"), instanceId: "codex" }),
      provider({
        provider: ProviderDriverKind.make("claudeAgent"),
        instanceId: "claudeAgent",
        enabled: false,
      }),
    ]);

    expect(enabledEntry && isProviderInstancePickerVisible(enabledEntry)).toBe(true);
    expect(disabledEntry && isProviderInstancePickerVisible(disabledEntry)).toBe(false);
  });
});

describe("applyProviderInstanceSettings", () => {
  it("uses settings when a streamed snapshot still reports a disabled default as enabled", () => {
    const entries = deriveProviderInstanceEntries([
      provider({ provider: ProviderDriverKind.make("codex"), instanceId: "codex" }),
    ]);
    const [entry] = applyProviderInstanceSettings(entries, {
      providerInstances: {
        [ProviderInstanceId.make("codex")]: {
          driver: ProviderDriverKind.make("codex"),
          enabled: false,
        },
      },
      providers: {} as never,
    });

    expect(entry?.enabled).toBe(false);
  });

  it("treats a removed custom instance snapshot as disabled", () => {
    const entries = deriveProviderInstanceEntries([
      provider({
        provider: ProviderDriverKind.make("claudeAgent"),
        instanceId: "claude_work",
      }),
    ]);
    const [entry] = applyProviderInstanceSettings(entries, {
      providerInstances: {},
      providers: {} as never,
    });

    expect(entry?.enabled).toBe(false);
  });
});

describe("deriveProviderInstanceEntries", () => {
  it("uses explicit instance id and driver kind from the snapshot", () => {
    const snapshot = provider({
      provider: ProviderDriverKind.make("codex"),
      instanceId: "codex_personal",
    });
    const [entry] = deriveProviderInstanceEntries([snapshot]);

    expect(entry?.instanceId).toBe("codex_personal");
    expect(entry?.driverKind).toBe("codex");
    expect(entry?.isDefault).toBe(false);
  });
});

describe("resolveSelectableProviderInstance", () => {
  it("returns the requested instance when it is enabled and available", () => {
    const requested = ProviderInstanceId.make("claude_work");
    const providers = [
      provider({ provider: ProviderDriverKind.make("codex"), instanceId: "codex" }),
      provider({ provider: ProviderDriverKind.make("claudeAgent"), instanceId: requested }),
    ];

    expect(resolveSelectableProviderInstance(providers, requested)).toBe(requested);
  });

  it("falls back to the first enabled and available instance", () => {
    const disabled = ProviderInstanceId.make("codex");
    const fallback = ProviderInstanceId.make("claudeAgent");
    const providers = [
      provider({
        provider: ProviderDriverKind.make("codex"),
        instanceId: disabled,
        enabled: false,
      }),
      provider({ provider: ProviderDriverKind.make("claudeAgent"), instanceId: fallback }),
    ];

    expect(resolveSelectableProviderInstance(providers, disabled)).toBe(fallback);
  });

  it("does not return disabled, unavailable, or unknown instances when none are sendable", () => {
    const disabled = ProviderInstanceId.make("codex");
    const unavailable = ProviderInstanceId.make("claudeAgent");
    const unknown = ProviderInstanceId.make("removed_instance");
    const providers = [
      provider({
        provider: ProviderDriverKind.make("codex"),
        instanceId: disabled,
        enabled: false,
      }),
      provider({
        provider: ProviderDriverKind.make("claudeAgent"),
        instanceId: unavailable,
        availability: "unavailable",
      }),
    ];

    expect(resolveSelectableProviderInstance(providers, disabled)).toBeUndefined();
    expect(resolveSelectableProviderInstance(providers, unavailable)).toBeUndefined();
    expect(resolveSelectableProviderInstance(providers, unknown)).toBeUndefined();
  });
});

describe("resolveProviderDriverKindForInstanceSelection", () => {
  it("maps custom provider instance ids back to their driver kind", () => {
    const providers = [
      provider({ provider: ProviderDriverKind.make("codex"), instanceId: "codex" }),
      provider({
        provider: ProviderDriverKind.make("claudeAgent"),
        instanceId: "claude_openrouter",
        displayName: "Claude OpenRouter",
      }),
    ];
    const entries = deriveProviderInstanceEntries(providers);

    expect(
      resolveProviderDriverKindForInstanceSelection(
        entries,
        providers,
        ProviderInstanceId.make("claude_openrouter"),
      ),
    ).toBe("claudeAgent");
  });

  it("does not guess a provider kind when the instance selection is unknown", () => {
    const providers = [
      provider({ provider: ProviderDriverKind.make("codex"), instanceId: "codex", enabled: false }),
      provider({ provider: ProviderDriverKind.make("claudeAgent"), instanceId: "claudeAgent" }),
    ];
    const entries = deriveProviderInstanceEntries(providers);

    expect(
      resolveProviderDriverKindForInstanceSelection(
        entries,
        providers,
        ProviderInstanceId.make("removed_instance"),
      ),
    ).toBeUndefined();
  });
});

describe("selectModelPickerRailInstances", () => {
  const entry = (driverKind: string, instanceId: string, enabled = true) =>
    ({
      instanceId,
      driverKind,
      enabled,
      displayName: instanceId,
    }) as unknown as ProviderInstanceEntry;

  it("keeps Claude Code's rail beside Sparky's catalogs", () => {
    const rail = selectModelPickerRailInstances(
      [entry("sparky", "sparky"), entry("claudeAgent", "claudeAgent"), entry("codex", "codex")],
      { sparkyCatalogsShown: true },
    );
    expect(rail.map((item) => item.instanceId)).toEqual(["claudeAgent"]);
  });

  it("hides disabled Claude Code instances", () => {
    const rail = selectModelPickerRailInstances([entry("claudeAgent", "claudeAgent", false)], {
      sparkyCatalogsShown: true,
    });
    expect(rail).toEqual([]);
  });

  it("shows every enabled instance when Sparky catalogs are not shown", () => {
    const rail = selectModelPickerRailInstances(
      [entry("sparky", "sparky"), entry("claudeAgent", "claudeAgent")],
      { sparkyCatalogsShown: false },
    );
    expect(rail.map((item) => item.instanceId)).toEqual(["sparky", "claudeAgent"]);
  });
});

describe("pickDefaultComposerInstance", () => {
  const model = { slug: "m", name: "M", isCustom: false, capabilities: { optionDescriptors: [] } };

  it("prefers Sparky when it has models", () => {
    const entries = deriveProviderInstanceEntries([
      provider({
        provider: ProviderDriverKind.make("claudeAgent"),
        instanceId: "claudeAgent",
        models: [model],
      }),
      provider({
        provider: ProviderDriverKind.make("sparky"),
        instanceId: "sparky",
        models: [model],
      }),
    ]);
    expect(pickDefaultComposerInstance(entries)?.instanceId).toBe("sparky");
  });

  it("falls back to a configured Claude Code instance when Sparky has no models", () => {
    const entries = deriveProviderInstanceEntries([
      provider({ provider: ProviderDriverKind.make("sparky"), instanceId: "sparky", models: [] }),
      provider({
        provider: ProviderDriverKind.make("claudeAgent"),
        instanceId: "claudeAgent",
        models: [model],
      }),
    ]);
    expect(pickDefaultComposerInstance(entries)?.instanceId).toBe("claudeAgent");
  });

  it("skips disabled instances even if they have models", () => {
    const entries = deriveProviderInstanceEntries([
      provider({
        provider: ProviderDriverKind.make("sparky"),
        instanceId: "sparky",
        enabled: false,
        models: [model],
      }),
      provider({
        provider: ProviderDriverKind.make("claudeAgent"),
        instanceId: "claudeAgent",
        models: [model],
      }),
    ]);
    expect(pickDefaultComposerInstance(entries)?.instanceId).toBe("claudeAgent");
  });

  it("returns undefined when no instance has models", () => {
    const entries = deriveProviderInstanceEntries([
      provider({ provider: ProviderDriverKind.make("sparky"), instanceId: "sparky", models: [] }),
    ]);
    expect(pickDefaultComposerInstance(entries)).toBeUndefined();
  });
});

describe("resolveInheritedComposerInstanceId", () => {
  const model = { slug: "m", name: "M", isCustom: false, capabilities: { optionDescriptors: [] } };
  const sparky = ProviderInstanceId.make("sparky");
  const claude = ProviderInstanceId.make("claudeAgent");

  it("moves an inherited Sparky with no models to a ready Claude Code", () => {
    const entries = deriveProviderInstanceEntries([
      provider({ provider: ProviderDriverKind.make("sparky"), instanceId: "sparky", models: [] }),
      provider({
        provider: ProviderDriverKind.make("claudeAgent"),
        instanceId: "claudeAgent",
        models: [model],
      }),
    ]);
    expect(resolveInheritedComposerInstanceId(entries, sparky)).toBe(claude);
    expect(resolveInheritedComposerInstanceId(entries, null)).toBe(claude);
  });

  it("keeps the inherited instance when it has models", () => {
    const entries = deriveProviderInstanceEntries([
      provider({
        provider: ProviderDriverKind.make("sparky"),
        instanceId: "sparky",
        models: [model],
      }),
      provider({
        provider: ProviderDriverKind.make("claudeAgent"),
        instanceId: "claudeAgent",
        models: [model],
      }),
    ]);
    expect(resolveInheritedComposerInstanceId(entries, claude)).toBe(claude);
    expect(resolveInheritedComposerInstanceId(entries, sparky)).toBe(sparky);
  });

  it("does not treat a disabled Claude Code as a replacement", () => {
    const entries = deriveProviderInstanceEntries([
      provider({ provider: ProviderDriverKind.make("sparky"), instanceId: "sparky", models: [] }),
      provider({
        provider: ProviderDriverKind.make("claudeAgent"),
        instanceId: "claudeAgent",
        enabled: false,
        models: [model],
      }),
    ]);
    expect(resolveInheritedComposerInstanceId(entries, sparky)).toBe(sparky);
  });

  it("keeps the inherited Sparky when no instance has models", () => {
    const entries = deriveProviderInstanceEntries([
      provider({ provider: ProviderDriverKind.make("sparky"), instanceId: "sparky", models: [] }),
      provider({
        provider: ProviderDriverKind.make("claudeAgent"),
        instanceId: "claudeAgent",
        models: [],
      }),
    ]);
    expect(resolveInheritedComposerInstanceId(entries, sparky)).toBe(sparky);
  });
});
