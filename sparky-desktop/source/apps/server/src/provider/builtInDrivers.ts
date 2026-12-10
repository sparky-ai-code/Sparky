/**
 * BUILT_IN_DRIVERS — the static set of `ProviderDriver`s this build ships
 * with.
 *
 * Every driver that the server knows how to instantiate from settings is
 * listed here. The `ProviderInstanceRegistry` iterates this array when
 * resolving `providerInstances` entries; anything not in the array surfaces
 * as an `"unavailable"` shadow snapshot at runtime (see
 * `buildUnavailableProviderSnapshot`).
 *
 * The aggregated Sparky driver owns the API model catalogs. Claude Code is
 * registered separately because it owns its own CLI login and transcripts.
 *
 * Adding a new first-party driver means:
 *   1. implement `ProviderDriver` in a sibling `Drivers/<Name>Driver.ts`,
 *   2. add it to this array,
 *   3. ensure the runtime layer satisfies its declared `R`.
 *
 * The aggregated `BuiltInDriversEnv` type is the union of every driver's
 * env requirement — the registry layer's `R` is this type, and the runtime
 * layer (ChildProcessSpawner, FileSystem, Path, ServerConfig,
 * must satisfy it.
 *
 * @module provider/builtInDrivers
 */
import { ClaudeCodeDriver } from "./Drivers/ClaudeCodeDriver.ts";
import { OpenCodeDriver } from "./Drivers/OpenCodeDriver.ts";
import { SparkyDriver } from "./Drivers/SparkyDriver.ts";
import type { AnyProviderDriver } from "./ProviderDriver.ts";
import type { ServerSettingsService } from "../serverSettings.ts";
import type { ServerConfig } from "../config.ts";
import type { ProviderEventLoggers } from "./Layers/ProviderEventLoggers.ts";

/**
 * Union of infrastructure services required to construct any built-in
 * driver. The registry layer declares `R = BuiltInDriversEnv`; the runtime
 * layer must provide every service in this union.
 */
export type BuiltInDriversEnv = ServerSettingsService | ServerConfig | ProviderEventLoggers;

export const BUILT_IN_DRIVERS: ReadonlyArray<AnyProviderDriver<BuiltInDriversEnv>> = [
  SparkyDriver,
  ClaudeCodeDriver,
  OpenCodeDriver,
];

/**
 * Sparky Flash ships one provider: the built-in Sparky driver. Claude Code
 * and any other driver are not registered, so their instances never start.
 */
export const FLASH_DRIVERS: ReadonlyArray<AnyProviderDriver<BuiltInDriversEnv>> = [SparkyDriver];

/** The driver set for this build: all built-ins, or Flash's single driver. */
export const builtInDriversFor = (
  flash: boolean,
): ReadonlyArray<AnyProviderDriver<BuiltInDriversEnv>> =>
  flash ? FLASH_DRIVERS : BUILT_IN_DRIVERS;
