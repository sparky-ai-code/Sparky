/**
 * ProviderInstanceRegistryHydration — derive a `ProviderInstanceConfigMap`
 * from `ServerSettings` and keep `ProviderInstanceRegistry` in sync with it.
 *
 * The server still reads two shapes:
 *
 *   1. `settings.providerInstances` — the new driver-agnostic map the
 *      registry expects. Keyed by `ProviderInstanceId`, values are
 *      `ProviderInstanceConfig` envelopes.
 *   2. `settings.providers.<kind>` — the legacy single-instance-per-driver
 *      fields (`providers.codex`, `providers.claudeAgent`, …). These are
 *      the source of truth for every deployment that hasn't been migrated
 *      yet to an explicit `providerInstances` entry.
 *
 * This module bridges (2) into (1) and wires the resulting map into a
 * mutable registry. For every built-in driver whose id is not already
 * present in `providerInstances` (keyed on
 * `defaultInstanceIdForDriver(driverKind)` — literally the driver kind as a
 * routing slug), we synthesize an envelope from the legacy field. The
 * registry decodes both flavours through the same `configSchema` and ends
 * up with one uniform `ProviderInstance` per entry.
 *
 * Explicit `providerInstances` entries always win — users can already
 * override the legacy `providers.<kind>` blob by authoring a
 * `providerInstances.codex` entry with a matching driver, and we don't
 * want the synthesized envelope to silently stomp their config.
 *
 * Hot-reload
 * ----------
 * On layer build we:
 *   1. Read the current `ServerSettings` once and use it to seed the
 *      registry's initial state via `ProviderInstanceRegistryMutableLayer`.
 *   2. Fork a daemon fiber (lifetime tied to the layer's scope) that
 *      subscribes to `ServerSettingsService.streamChanges` and calls
 *      `ProviderInstanceRegistryMutator.reconcile` on every emission.
 *
 * Failures inside the watcher are logged and swallowed so a single bad
 * settings emission cannot kill the registry. Unknown drivers and invalid
 * configs already round-trip through the registry's own "unavailable"
 * shadow bucket.
 *
 * @module provider/Layers/ProviderInstanceRegistryHydration
 */
import {
  defaultInstanceIdForDriver,
  type ProviderInstanceConfig,
  type ProviderInstanceConfigMap,
  ServerSettings,
} from "@sparky/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import { ServerConfig } from "../../config.ts";
import { ServerSettingsService } from "../../serverSettings.ts";
import {
  BUILT_IN_DRIVERS,
  builtInDriversFor,
  FLASH_DRIVERS,
  type BuiltInDriversEnv,
} from "../builtInDrivers.ts";
import type { AnyProviderDriver } from "../ProviderDriver.ts";
import { ProviderInstanceRegistry } from "../Services/ProviderInstanceRegistry.ts";
import { ProviderInstanceRegistryMutator } from "../Services/ProviderInstanceRegistryMutator.ts";
import { ProviderInstanceRegistryMutableLayer } from "./ProviderInstanceRegistryLive.ts";

/**
 * Synthesize a `ProviderInstanceConfigMap` from a `ServerSettings` snapshot.
 *
 * Strategy:
 *   1. Copy all explicit `settings.providerInstances` entries verbatim.
 *   2. For each built-in driver whose `defaultInstanceIdForDriver(id)` key
 *      is *not* already in the explicit map, synthesize an entry from the
 *      matching legacy `settings.providers.<kind>` blob.
 *
 * In Sparky Flash (`drivers === FLASH_DRIVERS`) explicit entries for
 * drivers Flash does not ship are dropped instead of surfacing as
 * "unavailable" providers.
 *
 * The returned map is the input the registry consumes; pure & exported
 * separately so the hydration logic can be exercised by unit tests
 * without layering.
 */
export const deriveProviderInstanceConfigMap = (
  settings: ServerSettings,
  drivers: ReadonlyArray<AnyProviderDriver<BuiltInDriversEnv>> = BUILT_IN_DRIVERS,
): ProviderInstanceConfigMap => {
  const configMap: Record<string, ProviderInstanceConfig> = {
    ...settings.providerInstances,
  };
  if (drivers === FLASH_DRIVERS) {
    const shipped = new Set(drivers.map((driver) => String(driver.driverKind)));
    for (const [instanceId, entry] of Object.entries(configMap)) {
      if (!shipped.has(String(entry.driver))) {
        delete configMap[instanceId];
      }
    }
  }
  const legacyProviders = settings.providers as unknown as Record<string, unknown>;

  for (const driver of drivers) {
    const instanceId = defaultInstanceIdForDriver(driver.driverKind);
    if (configMap[instanceId] !== undefined) {
      continue;
    }

    const legacyConfig = legacyProviders[String(driver.driverKind)] ?? driver.defaultConfig();
    const enabled =
      typeof legacyConfig === "object" &&
      legacyConfig !== null &&
      !Array.isArray(legacyConfig) &&
      typeof (legacyConfig as { readonly enabled?: unknown }).enabled === "boolean"
        ? (legacyConfig as { readonly enabled: boolean }).enabled
        : true;

    configMap[instanceId] = {
      driver: driver.driverKind,
      displayName: driver.metadata.displayName,
      enabled,
      environment: [],
      config: legacyConfig,
    } satisfies ProviderInstanceConfig;
  }

  return configMap as ProviderInstanceConfigMap;
};

/**
 * Layer that consumes `ProviderInstanceRegistryMutator` and forks a
 * settings-watcher fiber. The fiber's lifetime is tied to the enclosing
 * layer scope (process lifetime in production), so it is interrupted on
 * shutdown without leaking.
 *
 * Errors inside the watcher are logged and swallowed — the registry's own
 * "unavailable" bucket already absorbs unknown drivers and invalid
 * configs, so the only way the watcher could fail is a settings stream
 * tear-down, which logs and exits cleanly.
 */
const makeSettingsWatcher = (drivers: ReadonlyArray<AnyProviderDriver<BuiltInDriversEnv>>) =>
  Layer.effectDiscard(
    Effect.gen(function* () {
      const mutator = yield* ProviderInstanceRegistryMutator;
      const serverSettings = yield* ServerSettingsService;
      const settingsChanges = serverSettings.subscribeChanges
        ? Stream.fromSubscription(yield* serverSettings.subscribeChanges)
        : serverSettings.streamChanges;
      yield* settingsChanges.pipe(
        Stream.runForEach((next) =>
          mutator
            .reconcile(deriveProviderInstanceConfigMap(next, drivers))
            .pipe(
              Effect.catchCause((cause) =>
                Effect.logError("ProviderInstanceRegistry reconcile failed", cause),
              ),
            ),
        ),
        Effect.forkScoped,
      );
    }),
  );

/**
 * Hydrate `ProviderInstanceRegistry` from `ServerSettings` and keep it in
 * sync with subsequent `streamChanges` emissions.
 *
 * The Layer's two halves:
 *   - `ProviderInstanceRegistryMutableLayer` produces the registry +
 *     mutator from the initial config map. Its scope owns every
 *     per-instance child scope created during reconcile.
 *   - `SettingsWatcherLive` consumes the mutator and runs a daemon fiber
 *     in the same scope.
 *
 * Composing via `Layer.provideMerge` makes the watcher's deps available
 * from the mutable layer while still surfacing the registry as an output.
 * The mutator tag is technically also exposed; only this module imports
 * it, so the visibility leak is harmless in practice.
 */
export const ProviderInstanceRegistryHydrationLive: Layer.Layer<
  ProviderInstanceRegistry,
  never,
  BuiltInDriversEnv | ServerSettingsService
> = Layer.unwrap(
  Effect.gen(function* () {
    const { flash } = yield* ServerConfig;
    const drivers = builtInDriversFor(flash);
    const serverSettings = yield* ServerSettingsService;
    const initialSettings: ServerSettings | undefined = yield* serverSettings.getSettings.pipe(
      Effect.orElseSucceed(() => undefined),
    );
    const initialConfigMap =
      initialSettings === undefined
        ? ({} as ProviderInstanceConfigMap)
        : deriveProviderInstanceConfigMap(initialSettings, drivers);

    const mutableLayer = ProviderInstanceRegistryMutableLayer({
      drivers,
      configMap: initialConfigMap,
    });

    return makeSettingsWatcher(drivers).pipe(Layer.provideMerge(mutableLayer));
  }),
) as Layer.Layer<ProviderInstanceRegistry, never, BuiltInDriversEnv | ServerSettingsService>;
