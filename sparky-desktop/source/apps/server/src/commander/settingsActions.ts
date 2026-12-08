/**
 * Typed, allow-listed settings actions for Commanders (spec section 8, section 5).
 *
 * A Commander never writes arbitrary settings paths. Every change goes through a
 * registry entry that names the surface (server, desktop client, or web
 * appearance), the path, and a value validator. Anything not in the registry is
 * rejected. Anything that touches a secret, sends data outside the machine, or
 * changes a safety gate is held for the user. Every applied change is logged with
 * its previous value so the user can roll it back.
 *
 * Pure apart from the injected backend and activity log ports.
 *
 * @module commander/settingsActions
 */
import { askUser, type CommanderDecision, type UserGateReason } from "./autonomy.ts";

export type SettingsSurface = "server" | "client" | "appearance";

export type SettingValueSpec =
  | { readonly type: "boolean" }
  | { readonly type: "enum"; readonly values: readonly string[] }
  | { readonly type: "int"; readonly min: number; readonly max: number }
  | { readonly type: "string"; readonly maxLength: number }
  | { readonly type: "hex-color"; readonly nullable: boolean }
  | { readonly type: "model-selection"; readonly nullable: boolean };

/**
 * `outside-machine`: the setting sends data off the machine.
 * `safety`: the setting turns off a confirmation or grants a capability.
 */
export type SettingGate = "outside-machine" | "safety";

export interface SettingDefinition {
  /** Stable id used in requests and the activity log, e.g. `server.sparkyPersonality`. */
  readonly key: string;
  readonly surface: SettingsSurface;
  /** Path inside that surface's document. */
  readonly path: readonly string[];
  readonly spec: SettingValueSpec;
  readonly gate?: SettingGate;
}

const MAX_TEXT = 4000;
const PROVIDERS = ["codex", "claudeAgent", "cursor", "grok", "opencode"] as const;

const bool = { type: "boolean" } as const satisfies SettingValueSpec;

function providerEnabled(driver: string): SettingDefinition {
  return {
    key: `server.providers.${driver}.enabled`,
    surface: "server",
    path: ["providers", driver, "enabled"],
    spec: bool,
  };
}

/**
 * The allow-list. Adding a setting here is the only way a Commander can change it.
 * Secrets (tokens, API keys, environment variables, MCP server auth) are deliberately
 * absent; see `SECRET_PATH_PATTERN` below.
 */
export const COMMANDER_SETTINGS: readonly SettingDefinition[] = [
  // Server settings: behaviour, provider and model configuration.
  {
    key: "server.sparkyPersonality",
    surface: "server",
    path: ["sparkyPersonality"],
    spec: { type: "enum", values: ["coding", "everyday"] },
  },
  {
    key: "server.enableAssistantStreaming",
    surface: "server",
    path: ["enableAssistantStreaming"],
    spec: bool,
  },
  {
    key: "server.sparkyProcessPrewarming",
    surface: "server",
    path: ["sparkyProcessPrewarming"],
    spec: bool,
  },
  {
    key: "server.enableProviderUpdateChecks",
    surface: "server",
    path: ["enableProviderUpdateChecks"],
    spec: bool,
  },
  {
    key: "server.defaultThreadEnvMode",
    surface: "server",
    path: ["defaultThreadEnvMode"],
    spec: { type: "enum", values: ["local", "worktree"] },
  },
  {
    key: "server.newWorktreesStartFromOrigin",
    surface: "server",
    path: ["newWorktreesStartFromOrigin"],
    spec: bool,
  },
  {
    key: "server.addProjectBaseDirectory",
    surface: "server",
    path: ["addProjectBaseDirectory"],
    spec: { type: "string", maxLength: 1024 },
  },
  {
    key: "server.customInstructions",
    surface: "server",
    path: ["customInstructions"],
    spec: { type: "string", maxLength: MAX_TEXT },
  },
  {
    key: "server.textGenerationModelSelection",
    surface: "server",
    path: ["textGenerationModelSelection"],
    spec: { type: "model-selection", nullable: false },
  },
  ...PROVIDERS.map(providerEnabled),
  {
    key: "server.checkpoints.enabled",
    surface: "server",
    path: ["checkpoints", "enabled"],
    spec: bool,
  },
  {
    key: "server.checkpoints.beforeTerminalCommands",
    surface: "server",
    path: ["checkpoints", "beforeTerminalCommands"],
    spec: bool,
  },
  {
    key: "server.checkpoints.afterTerminalCommands",
    surface: "server",
    path: ["checkpoints", "afterTerminalCommands"],
    spec: bool,
  },
  {
    key: "server.checkpoints.automaticCleanup",
    surface: "server",
    path: ["checkpoints", "automaticCleanup"],
    spec: bool,
  },
  {
    key: "server.checkpoints.maximumCheckpointsPerProject",
    surface: "server",
    path: ["checkpoints", "maximumCheckpointsPerProject"],
    spec: { type: "int", min: 1, max: 100000 },
  },
  {
    key: "server.checkpoints.maximumTotalStorageBytes",
    surface: "server",
    path: ["checkpoints", "maximumTotalStorageBytes"],
    spec: { type: "int", min: 1, max: Number.MAX_SAFE_INTEGER },
  },
  {
    key: "server.checkpoints.maximumFileSizeBytes",
    surface: "server",
    path: ["checkpoints", "maximumFileSizeBytes"],
    spec: { type: "int", min: 1, max: Number.MAX_SAFE_INTEGER },
  },
  {
    key: "server.computerUse.enabled",
    surface: "server",
    path: ["computerUse", "enabled"],
    spec: bool,
    gate: "safety",
  },
  {
    key: "server.computerUse.customInstructions",
    surface: "server",
    path: ["computerUse", "customInstructions"],
    spec: { type: "string", maxLength: MAX_TEXT },
  },
  {
    key: "server.computerUse.cursorThemeId",
    surface: "server",
    path: ["computerUse", "cursorThemeId"],
    spec: { type: "string", maxLength: 128 },
  },
  {
    key: "server.observability.otlpTracesUrl",
    surface: "server",
    path: ["observability", "otlpTracesUrl"],
    spec: { type: "string", maxLength: 2048 },
    gate: "outside-machine",
  },
  {
    key: "server.observability.otlpMetricsUrl",
    surface: "server",
    path: ["observability", "otlpMetricsUrl"],
    spec: { type: "string", maxLength: 2048 },
    gate: "outside-machine",
  },
  {
    key: "server.sparkyCloudUrl",
    surface: "server",
    path: ["sparkyCloudUrl"],
    spec: { type: "string", maxLength: 2048 },
    gate: "outside-machine",
  },

  // Desktop client settings: sidebar, layout, display, and review preferences.
  {
    key: "client.onboardingCompleted",
    surface: "client",
    path: ["onboardingCompleted"],
    spec: bool,
  },
  {
    key: "client.profileName",
    surface: "client",
    path: ["profileName"],
    spec: { type: "string", maxLength: 128 },
  },
  {
    key: "client.cloudDataSharingEnabled",
    surface: "client",
    path: ["cloudDataSharingEnabled"],
    spec: bool,
    gate: "outside-machine",
  },
  {
    key: "client.autoOpenPlanSidebar",
    surface: "client",
    path: ["autoOpenPlanSidebar"],
    spec: bool,
  },
  { key: "client.focusMode", surface: "client", path: ["focusMode"], spec: bool },
  {
    key: "client.persistentBrowserProfileEnabled",
    surface: "client",
    path: ["persistentBrowserProfileEnabled"],
    spec: bool,
    gate: "safety",
  },
  {
    key: "client.confirmThreadArchive",
    surface: "client",
    path: ["confirmThreadArchive"],
    spec: bool,
    gate: "safety",
  },
  {
    key: "client.confirmThreadDelete",
    surface: "client",
    path: ["confirmThreadDelete"],
    spec: bool,
    gate: "safety",
  },
  {
    key: "client.diffIgnoreWhitespace",
    surface: "client",
    path: ["diffIgnoreWhitespace"],
    spec: bool,
  },
  { key: "client.wordWrap", surface: "client", path: ["wordWrap"], spec: bool },
  {
    key: "client.sidebarLayout",
    surface: "client",
    path: ["sidebarLayout"],
    spec: { type: "enum", values: ["vertical", "horizontal"] },
  },
  {
    key: "client.sidebarProjectGroupingMode",
    surface: "client",
    path: ["sidebarProjectGroupingMode"],
    spec: { type: "enum", values: ["repository", "repository_path", "separate"] },
  },
  {
    key: "client.sidebarProjectSortOrder",
    surface: "client",
    path: ["sidebarProjectSortOrder"],
    spec: { type: "enum", values: ["updated_at", "created_at", "manual"] },
  },
  {
    key: "client.sidebarThreadSortOrder",
    surface: "client",
    path: ["sidebarThreadSortOrder"],
    spec: { type: "enum", values: ["updated_at", "created_at"] },
  },
  {
    key: "client.sidebarThreadPreviewCount",
    surface: "client",
    path: ["sidebarThreadPreviewCount"],
    spec: { type: "int", min: 1, max: 24 },
  },
  {
    key: "client.sidebarThreadsGroupedByProject",
    surface: "client",
    path: ["sidebarThreadsGroupedByProject"],
    spec: bool,
  },
  {
    key: "client.timestampFormat",
    surface: "client",
    path: ["timestampFormat"],
    spec: { type: "enum", values: ["locale", "12-hour", "24-hour"] },
  },
  {
    key: "client.streamingTextAnimation",
    surface: "client",
    path: ["streamingTextAnimation"],
    spec: { type: "enum", values: ["lift", "words"] },
  },
  {
    key: "client.modelSelectorStyle",
    surface: "client",
    path: ["modelSelectorStyle"],
    spec: { type: "enum", values: ["menu", "slider"] },
  },
  {
    key: "client.pullRequestReviewFocus",
    surface: "client",
    path: ["pullRequestReviewFocus"],
    spec: { type: "enum", values: ["security", "all", "critical", "simple"] },
  },
  {
    key: "client.pullRequestReviewEffort",
    surface: "client",
    path: ["pullRequestReviewEffort"],
    spec: { type: "enum", values: ["quick", "thorough", "deep"] },
  },
  {
    key: "client.pullRequestReviewModelSelection",
    surface: "client",
    path: ["pullRequestReviewModelSelection"],
    spec: { type: "model-selection", nullable: true },
  },

  // Web appearance (theme, layout, and display preferences kept in the browser).
  {
    key: "appearance.theme",
    surface: "appearance",
    path: ["theme"],
    spec: { type: "string", maxLength: 64 },
  },
  { key: "appearance.compact", surface: "appearance", path: ["compact"], spec: bool },
  {
    key: "appearance.hoverStyle",
    surface: "appearance",
    path: ["hoverStyle"],
    spec: { type: "enum", values: ["subtle", "colorful"] },
  },
  {
    key: "appearance.roundedness",
    surface: "appearance",
    path: ["roundedness"],
    spec: { type: "enum", values: ["soft", "rounded", "sharp"] },
  },
  {
    key: "appearance.customColor",
    surface: "appearance",
    path: ["customColor"],
    spec: { type: "hex-color", nullable: true },
  },
];

const SETTINGS_BY_KEY: ReadonlyMap<string, SettingDefinition> = new Map(
  COMMANDER_SETTINGS.map((setting) => [setting.key, setting]),
);

/**
 * Path segments that name credentials. Any request whose key or path matches is
 * a secret request, even when the key is not in the allow-list.
 */
export const SECRET_PATH_PATTERN =
  /token|secret|passw|api[-_]?key|credential|auth|environment|cookie|session/i;

export function findCommanderSetting(key: string): SettingDefinition | undefined {
  return SETTINGS_BY_KEY.get(key);
}

export function isSecretSettingKey(key: string): boolean {
  return SECRET_PATH_PATTERN.test(key);
}

export type ValueValidation =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly message: string };

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

function isModelSelection(value: unknown): value is { instanceId: string; model: string } {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.instanceId === "string" &&
    v.instanceId.trim().length > 0 &&
    typeof v.model === "string" &&
    v.model.trim().length > 0
  );
}

/** Check a proposed value against a setting's spec. Never throws. */
export function validateSettingValue(spec: SettingValueSpec, value: unknown): ValueValidation {
  switch (spec.type) {
    case "boolean":
      return typeof value === "boolean"
        ? { ok: true, value }
        : { ok: false, message: "Expected true or false." };
    case "enum":
      return typeof value === "string" && spec.values.includes(value)
        ? { ok: true, value }
        : { ok: false, message: `Expected one of: ${spec.values.join(", ")}.` };
    case "int":
      return typeof value === "number" &&
        Number.isInteger(value) &&
        value >= spec.min &&
        value <= spec.max
        ? { ok: true, value }
        : { ok: false, message: `Expected a whole number from ${spec.min} to ${spec.max}.` };
    case "string":
      return typeof value === "string" && value.length <= spec.maxLength
        ? { ok: true, value: value.trim() }
        : { ok: false, message: `Expected text up to ${spec.maxLength} characters.` };
    case "hex-color":
      if (value === null && spec.nullable) return { ok: true, value };
      return typeof value === "string" && HEX_COLOR.test(value)
        ? { ok: true, value }
        : { ok: false, message: "Expected a color like #175BFF." };
    case "model-selection":
      if (value === null && spec.nullable) return { ok: true, value };
      return isModelSelection(value)
        ? { ok: true, value }
        : { ok: false, message: "Expected a model selection with instanceId and model." };
  }
}

export interface SettingChangeRequest {
  readonly key: string;
  readonly value: unknown;
  readonly commanderId: string;
  /** True only when the user named this setting directly in their message. */
  readonly userNamedSetting?: boolean;
}

/** Decide, before any read or write, whether this change may run on its own. */
export function decideSettingChange(request: SettingChangeRequest): CommanderDecision {
  const setting = findCommanderSetting(request.key);
  if (!setting) {
    // Unknown keys are rejected by applyCommanderSettingChange. A secret-looking
    // key is held for the user rather than rejected, so the Commander reports the wait.
    return isSecretSettingKey(request.key) ? askUser("settings-secret") : { kind: "autonomous" };
  }
  if (setting.gate) {
    const reason: UserGateReason =
      setting.gate === "outside-machine" ? "settings-outside-machine" : "settings-safety";
    return askUser(reason);
  }
  if (setting.spec.type === "int" && request.userNamedSetting !== true) {
    return askUser("settings-numeric-unnamed");
  }
  return { kind: "autonomous" };
}

export type SettingChangeOutcome =
  | {
      readonly status: "applied";
      readonly key: string;
      readonly previous: unknown;
      readonly next: unknown;
      readonly logEntry: SettingChangeLogEntry;
    }
  | {
      readonly status: "needs-user";
      readonly key: string;
      readonly reason: UserGateReason;
      readonly message: string;
    }
  | { readonly status: "rejected"; readonly key: string; readonly message: string }
  | { readonly status: "failed"; readonly key: string; readonly message: string };

/** Activity log entry for one Commander-initiated settings change. */
export interface SettingChangeLogEntry {
  readonly type: "settings.change";
  readonly commanderId: string;
  readonly key: string;
  readonly surface: SettingsSurface;
  readonly path: readonly string[];
  readonly previous: unknown;
  readonly next: unknown;
  readonly at: string;
  /** Set when the entry reverts an earlier change. */
  readonly rollbackOf?: string;
}

/** Read and write one settings document. Adapters live in the server and web layers. */
export interface SettingsBackend {
  read(surface: SettingsSurface, path: readonly string[]): Promise<unknown>;
  write(surface: SettingsSurface, path: readonly string[], value: unknown): Promise<void>;
}

/**
 * Port to the activity log (owned by the activity-log module). Every applied
 * change is appended here. If the append fails, the change is reverted so no
 * change goes unlogged.
 */
export interface SettingsActivityLog {
  append(entry: SettingChangeLogEntry): Promise<void>;
}

export interface SettingsActionDeps {
  readonly backend: SettingsBackend;
  readonly log: SettingsActivityLog;
  readonly now: () => Date;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Apply one Commander settings change: gate, validate, read the previous value,
 * write, then log. Returns a structured outcome; does not throw.
 */
export async function applyCommanderSettingChange(
  request: SettingChangeRequest,
  deps: SettingsActionDeps,
): Promise<SettingChangeOutcome> {
  const decision = decideSettingChange(request);
  if (decision.kind === "ask-user") {
    return {
      status: "needs-user",
      key: request.key,
      reason: decision.reason,
      message: decision.message,
    };
  }
  const setting = findCommanderSetting(request.key);
  if (!setting) {
    return { status: "rejected", key: request.key, message: "Unknown setting." };
  }
  const validation = validateSettingValue(setting.spec, request.value);
  if (!validation.ok) {
    return { status: "rejected", key: request.key, message: validation.message };
  }
  try {
    const previous = await deps.backend.read(setting.surface, setting.path);
    await deps.backend.write(setting.surface, setting.path, validation.value);
    const logEntry: SettingChangeLogEntry = {
      type: "settings.change",
      commanderId: request.commanderId,
      key: setting.key,
      surface: setting.surface,
      path: setting.path,
      previous,
      next: validation.value,
      at: deps.now().toISOString(),
    };
    try {
      await deps.log.append(logEntry);
    } catch (logError) {
      // Never leave an unlogged change: put the previous value back.
      await deps.backend.write(setting.surface, setting.path, previous);
      return {
        status: "failed",
        key: setting.key,
        message: `Change reverted because the activity log failed: ${errorMessage(logError)}`,
      };
    }
    return {
      status: "applied",
      key: setting.key,
      previous,
      next: validation.value,
      logEntry,
    };
  } catch (error) {
    return { status: "failed", key: setting.key, message: errorMessage(error) };
  }
}

/**
 * Build a request that restores the previous value from a log entry. The caller
 * sends it through `applyCommanderSettingChange` (for a Commander-driven rollback)
 * or writes it directly for a user-driven rollback from the activity log UI.
 */
export function rollbackRequestFor(
  entry: SettingChangeLogEntry,
  commanderId: string,
): SettingChangeRequest {
  return { key: entry.key, value: entry.previous, commanderId };
}
