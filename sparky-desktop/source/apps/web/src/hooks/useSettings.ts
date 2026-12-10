/**
 * Environment-scoped settings hooks.
 *
 * Abstracts the split between server-authoritative settings (persisted in
 * `settings.json` on the server, fetched via `server.getConfig`) and
 * client-only settings (persisted in localStorage).
 *
 * Live server settings always require an environment id. Primary-environment
 * access is intentionally named as such so environment-sensitive consumers
 * cannot silently read the wrong server's settings.
 */
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useAtomValue } from "@effect/atom-react";
import {
  DEFAULT_SERVER_SETTINGS,
  type EnvironmentId,
  ServerSettings,
  ServerSettingsPatch,
} from "@sparky/contracts";
import {
  type ClientSettingsPatch,
  type ClientSettings,
  DEFAULT_CLIENT_SETTINGS,
  type UnifiedSettings,
} from "@sparky/contracts/settings";
import { safeErrorLogAttributes } from "@sparky/client-runtime/errors";
import { ensureLocalApi } from "~/localApi";
import { readStoredLanguage } from "~/language";
import * as Struct from "effect/Struct";
import { primaryServerSettingsAtom, serverEnvironment } from "~/state/server";
import { usePrimaryEnvironment } from "~/state/environments";
import { useAtomCommand } from "~/state/use-atom-command";

const CLIENT_SETTINGS_PERSISTENCE_ERROR_SCOPE = "[CLIENT_SETTINGS]";

const clientSettingsListeners = new Set<() => void>();
const clientSettingsHydrationListeners = new Set<() => void>();
// Seed the language from the localStorage mirror so translated UI renders in the
// saved language before the async settings hydration completes.
let clientSettingsSnapshot: ClientSettings = {
  ...DEFAULT_CLIENT_SETTINGS,
  language: readStoredLanguage() ?? DEFAULT_CLIENT_SETTINGS.language,
};
let clientSettingsHydrated = false;
let clientSettingsHydrationPromise: Promise<void> | null = null;
let clientSettingsHydrationGeneration = 0;
// Set when saved settings could not be read. Hydration still completes so the
// UI renders, but the defaults are unconfirmed until a retry succeeds.
let clientSettingsLoadFailed = false;
// Set by any local edit made while the load is failed. That edit is newer than the
// file, so a later retry must not replace it with the file's older value.
let clientSettingsEditedSinceLoadFailed = false;
let clientSettingsRetryTimer: ReturnType<typeof setTimeout> | null = null;
const CLIENT_SETTINGS_RETRY_DELAYS_MS = [1_000, 5_000, 15_000];

function emitClientSettingsChange() {
  for (const listener of clientSettingsListeners) {
    listener();
  }
}

function emitClientSettingsHydrationChange() {
  for (const listener of clientSettingsHydrationListeners) {
    listener();
  }
}

function getClientSettingsSnapshot(): ClientSettings {
  return clientSettingsSnapshot;
}

function replaceClientSettingsSnapshot(settings: ClientSettings): void {
  clientSettingsSnapshot = settings;
  emitClientSettingsChange();
}

function setClientSettingsHydrated(nextHydrated: boolean): void {
  if (clientSettingsHydrated === nextHydrated) {
    return;
  }
  clientSettingsHydrated = nextHydrated;
  emitClientSettingsHydrationChange();
}

function subscribeClientSettings(listener: () => void): () => void {
  clientSettingsListeners.add(listener);
  void hydrateClientSettings();
  return () => {
    clientSettingsListeners.delete(listener);
  };
}

function getClientSettingsHydratedSnapshot(): boolean {
  return clientSettingsHydrated;
}

function getClientSettingsKnownSnapshot(): boolean {
  return clientSettingsHydrated && !clientSettingsLoadFailed;
}

function setClientSettingsLoadFailed(nextFailed: boolean): void {
  if (clientSettingsLoadFailed === nextFailed) {
    return;
  }
  clientSettingsLoadFailed = nextFailed;
  if (nextFailed) {
    clientSettingsEditedSinceLoadFailed = false;
  }
  emitClientSettingsHydrationChange();
}

function subscribeClientSettingsHydration(listener: () => void): () => void {
  clientSettingsHydrationListeners.add(listener);
  void hydrateClientSettings();
  return () => {
    clientSettingsHydrationListeners.delete(listener);
  };
}

async function hydrateClientSettings(): Promise<void> {
  if (clientSettingsHydrated) {
    return;
  }
  if (clientSettingsHydrationPromise) {
    return clientSettingsHydrationPromise;
  }

  const hydrationGeneration = clientSettingsHydrationGeneration;
  const nextHydration = (async () => {
    try {
      const persistedSettings = await ensureLocalApi().persistence.getClientSettings();
      if (hydrationGeneration !== clientSettingsHydrationGeneration) {
        return;
      }
      applyPersistedClientSettings(persistedSettings);
      setClientSettingsLoadFailed(false);
    } catch (error) {
      console.error(`${CLIENT_SETTINGS_PERSISTENCE_ERROR_SCOPE} hydrate failed`, {
        operation: "hydrate",
        ...safeErrorLogAttributes(error),
      });
      setClientSettingsLoadFailed(true);
      scheduleClientSettingsRetry(0);
    } finally {
      if (hydrationGeneration === clientSettingsHydrationGeneration) {
        setClientSettingsHydrated(true);
      }
    }
  })();

  const hydrationPromise = nextHydration.finally(() => {
    if (clientSettingsHydrationPromise === hydrationPromise) {
      clientSettingsHydrationPromise = null;
    }
  });
  clientSettingsHydrationPromise = hydrationPromise;

  return clientSettingsHydrationPromise;
}

// Full-document writes go through one queue so they reach disk in call order and the latest
// settings win. A failed write is logged and does not block the writes queued after it.
let clientSettingsWriteQueue: Promise<void> = Promise.resolve();

function enqueueClientSettingsWrite(
  settings: ClientSettings,
  operation: string,
  onSaved?: () => void,
): void {
  clientSettingsWriteQueue = clientSettingsWriteQueue
    .then(() => ensureLocalApi().persistence.setClientSettings(settings))
    .then(() => {
      onSaved?.();
    })
    .catch((error) => {
      console.error(`${CLIENT_SETTINGS_PERSISTENCE_ERROR_SCOPE} ${operation} failed`, {
        operation,
        ...safeErrorLogAttributes(error),
      });
    });
}

function applyPersistedClientSettings(persistedSettings: ClientSettings | null | undefined): void {
  if (!persistedSettings) {
    return;
  }
  const hydratedSettings = { ...DEFAULT_CLIENT_SETTINGS, ...persistedSettings };
  // 6 was the previous default; carry existing installs forward to the
  // new default while preserving any other explicitly chosen count.
  if (persistedSettings.sidebarThreadPreviewCount === 6) {
    hydratedSettings.sidebarThreadPreviewCount = DEFAULT_CLIENT_SETTINGS.sidebarThreadPreviewCount;
    enqueueClientSettingsWrite(hydratedSettings, "migrate-preview-count");
  }
  replaceClientSettingsSnapshot(hydratedSettings);
}

// Retries a failed read on a bounded backoff. Each attempt only runs if the
// previous one failed, so a persistently broken file stops after the last delay.
function scheduleClientSettingsRetry(attempt: number): void {
  const delayMs = CLIENT_SETTINGS_RETRY_DELAYS_MS[attempt];
  if (delayMs === undefined || clientSettingsRetryTimer !== null) {
    return;
  }
  clientSettingsRetryTimer = setTimeout(() => {
    clientSettingsRetryTimer = null;
    void retryClientSettingsRead(attempt);
  }, delayMs);
}

async function retryClientSettingsRead(attempt: number): Promise<void> {
  try {
    const persistedSettings = await ensureLocalApi().persistence.getClientSettings();
    if (clientSettingsEditedSinceLoadFailed) {
      // The local edit is newer than this read. Keep it, and let a successful save of
      // the notification preference establish whether that preference is known.
      return;
    }
    applyPersistedClientSettings(persistedSettings);
    setClientSettingsLoadFailed(false);
  } catch (error) {
    console.error(`${CLIENT_SETTINGS_PERSISTENCE_ERROR_SCOPE} retry failed`, {
      operation: "retry-hydrate",
      attempt: attempt + 1,
      ...safeErrorLogAttributes(error),
    });
    scheduleClientSettingsRetry(attempt + 1);
  }
}

function persistClientSettings(
  settings: ClientSettings,
  editsNotificationPreference: boolean,
): void {
  replaceClientSettingsSnapshot(settings);
  if (clientSettingsLoadFailed) {
    clientSettingsEditedSinceLoadFailed = true;
  }
  enqueueClientSettingsWrite(settings, "persist", () => {
    // A saved notification choice is now on disk, so the preference is known again.
    // Other saves are not enough: they would write the default over an unreadable file.
    if (editsNotificationPreference) {
      setClientSettingsLoadFailed(false);
    }
  });
}

// ── Key sets for routing patches ─────────────────────────────────────

// Patch-only intent keys (for example mcpServerAdd) are server settings too, so they must be routed there.
const SERVER_SETTINGS_KEYS = new Set<string>([
  ...Struct.keys(ServerSettings.fields),
  ...Struct.keys(ServerSettingsPatch.fields),
]);

function splitPatch(patch: Partial<UnifiedSettings> | ServerSettingsPatch): {
  serverPatch: ServerSettingsPatch;
  clientPatch: ClientSettingsPatch;
} {
  const serverPatch: Record<string, unknown> = {};
  const clientPatch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (SERVER_SETTINGS_KEYS.has(key)) {
      serverPatch[key] = value;
    } else {
      clientPatch[key] = value;
    }
  }
  return {
    serverPatch: serverPatch as ServerSettingsPatch,
    clientPatch: clientPatch as ClientSettingsPatch,
  };
}

// ── Hooks ────────────────────────────────────────────────────────────

/**
 * Non-hook accessor for the current merged client settings snapshot.
 * Used by non-React code paths (e.g. runtime services) that need the latest
 * settings without subscribing.
 */
export function getClientSettings(): ClientSettings {
  return getClientSettingsSnapshot();
}

export function useClientSettingsHydrated(): boolean {
  return useSyncExternalStore(
    subscribeClientSettingsHydration,
    getClientSettingsHydratedSnapshot,
    () => false,
  );
}

/**
 * True only when saved settings were actually read. Hydration can finish with
 * the defaults after a failed read, and those defaults must not be trusted for
 * preferences such as notification opt-outs.
 */
export function useClientSettingsPreferencesKnown(): boolean {
  return useSyncExternalStore(
    subscribeClientSettingsHydration,
    getClientSettingsKnownSnapshot,
    () => false,
  );
}

function useClientSettingsValue(): ClientSettings {
  return useSyncExternalStore(
    subscribeClientSettings,
    getClientSettingsSnapshot,
    () => DEFAULT_CLIENT_SETTINGS,
  );
}

export function mergeEnvironmentSettings(
  serverSettings: ServerSettings,
  clientSettings: ClientSettings,
): UnifiedSettings {
  return { ...serverSettings, ...clientSettings };
}

function useMergedSettings<T>(
  serverSettings: ServerSettings,
  selector: ((settings: UnifiedSettings) => T) | undefined,
): T {
  const clientSettings = useClientSettingsValue();

  const merged = useMemo<UnifiedSettings>(
    () => mergeEnvironmentSettings(serverSettings, clientSettings),
    [clientSettings, serverSettings],
  );

  return useMemo(() => (selector ? selector(merged) : (merged as T)), [merged, selector]);
}

export function useClientSettings<T = ClientSettings>(
  selector?: (settings: ClientSettings) => T,
): T {
  const settings = useClientSettingsValue();
  return useMemo(() => (selector ? selector(settings) : (settings as T)), [selector, settings]);
}

/** Read current settings for one environment, merged with client-local preferences. */
export function useEnvironmentSettings<T = UnifiedSettings>(
  environmentId: EnvironmentId,
  selector?: (settings: UnifiedSettings) => T,
): T {
  const serverSettings = useAtomValue(serverEnvironment.settingsValueAtom(environmentId));
  return useMergedSettings(serverSettings ?? DEFAULT_SERVER_SETTINGS, selector);
}

/** Primary-only settings access for the settings UI and other explicitly global surfaces. */
export function usePrimarySettings<T = UnifiedSettings>(
  selector?: (settings: UnifiedSettings) => T,
): T {
  return useMergedSettings(useAtomValue(primaryServerSettingsAtom), selector);
}

/**
 * Returns an updater that routes each key to the correct backing store.
 *
 * Server keys are optimistically patched in atom-backed server state, then
 * persisted via RPC. Client keys go through client persistence.
 */
function useUpdateSettingsTarget(environmentId: EnvironmentId | null) {
  const persistServerSettings = useAtomCommand(
    serverEnvironment.updateSettings,
    "server settings update",
  );
  const updateSettings = useCallback(
    (patch: Partial<UnifiedSettings> | ServerSettingsPatch) => {
      const { serverPatch, clientPatch } = splitPatch(patch);

      if (Object.keys(serverPatch).length > 0) {
        if (environmentId) {
          void persistServerSettings({
            environmentId,
            input: { patch: serverPatch },
          });
        }
      }

      if (Object.keys(clientPatch).length > 0) {
        persistClientSettings(
          {
            ...getClientSettingsSnapshot(),
            ...clientPatch,
          },
          "notifyOnAgentAttention" in clientPatch,
        );
      }
    },
    [environmentId, persistServerSettings],
  );

  return updateSettings;
}

export function useUpdateEnvironmentSettings(environmentId: EnvironmentId) {
  return useUpdateSettingsTarget(environmentId);
}

export function useUpdatePrimarySettings() {
  return useUpdateSettingsTarget(usePrimaryEnvironment()?.environmentId ?? null);
}

export function useUpdateClientSettings() {
  return useCallback((patch: ClientSettingsPatch) => {
    persistClientSettings(
      {
        ...getClientSettingsSnapshot(),
        ...patch,
      },
      "notifyOnAgentAttention" in patch,
    );
  }, []);
}

/**
 * Returns a getter for the latest client settings. Use it in updates that run after an
 * await or a delayed callback: a value captured during render may already be stale.
 */
export function useLatestClientSettings(): () => ClientSettings {
  return useCallback(() => getClientSettingsSnapshot(), []);
}

export function __resetClientSettingsPersistenceForTests(): void {
  clientSettingsHydrationGeneration += 1;
  clientSettingsSnapshot = DEFAULT_CLIENT_SETTINGS;
  clientSettingsHydrated = false;
  clientSettingsHydrationPromise = null;
  clientSettingsListeners.clear();
  clientSettingsHydrationListeners.clear();
}

export function __setClientSettingsForTests(settings: ClientSettings): void {
  clientSettingsHydrationGeneration += 1;
  clientSettingsSnapshot = settings;
  clientSettingsHydrated = true;
  clientSettingsHydrationPromise = null;
}
