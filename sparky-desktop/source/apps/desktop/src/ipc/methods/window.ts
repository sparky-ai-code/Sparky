// @effect-diagnostics nodeBuiltinImport:off - Electron main-process save dialog writes the user-chosen file path.
import {
  ContextMenuItemSchema,
  DesktopAppBadgeInputSchema,
  DesktopAppBrandingSchema,
  ScopedThreadRef,
  DesktopEnvironmentBootstrapSchema,
  DesktopNotificationInputSchema,
  DesktopThemeSchema,
  PickFolderOptionsSchema,
  PRIMARY_LOCAL_ENVIRONMENT_ID,
  SaveTextFileOptionsSchema,
  type DesktopEnvironmentBootstrap,
} from "@sparky/contracts";
import { randomUUID } from "node:crypto";
import * as Fs from "node:fs/promises";
import * as Path from "node:path";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import * as DesktopBackendPool from "../../backend/DesktopBackendPool.ts";
import * as DesktopLocalEnvironmentAuth from "../../backend/DesktopLocalEnvironmentAuth.ts";
import * as DesktopEnvironment from "../../app/DesktopEnvironment.ts";
import * as DesktopAppSettings from "../../settings/DesktopAppSettings.ts";
import * as DesktopWslBackend from "../../wsl/DesktopWslBackend.ts";
import * as DesktopWslEnvironment from "../../wsl/DesktopWslEnvironment.ts";
import * as ElectronDialog from "../../electron/ElectronDialog.ts";
import * as ElectronMenu from "../../electron/ElectronMenu.ts";
import * as ElectronNotification from "../../electron/ElectronNotification.ts";
import * as ElectronShell from "../../electron/ElectronShell.ts";
import * as ElectronTheme from "../../electron/ElectronTheme.ts";
import * as ElectronWindow from "../../electron/ElectronWindow.ts";
import * as IpcChannels from "../channels.ts";
import * as DesktopIpc from "../DesktopIpc.ts";
import {
  extractDistroFromUncPath,
  resolveWslPickFolderDefaultPath,
  wslUncPathToLinuxPath,
} from "../../wsl/wslPathParsing.ts";

const ContextMenuPosition = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
});

const ContextMenuInput = Schema.Struct({
  items: Schema.Array(ContextMenuItemSchema),
  position: Schema.optionalKey(ContextMenuPosition),
});

const PickFileOrFolderOptionsSchema = Schema.Struct({
  initialPath: Schema.optionalKey(Schema.NullOr(Schema.String)),
  targetEnvironmentId: Schema.optionalKey(Schema.String),
  kind: Schema.Literals(["file", "folder", "any"]),
});

function toWebSocketBaseUrl(httpBaseUrl: URL): string {
  const url = new URL(httpBaseUrl.href);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.href;
}

export const getAppBranding = DesktopIpc.makeSyncIpcMethod({
  channel: IpcChannels.GET_APP_BRANDING_CHANNEL,
  result: Schema.NullOr(DesktopAppBrandingSchema),
  handler: Effect.fn("desktop.ipc.window.getAppBranding")(function* () {
    const environment = yield* DesktopEnvironment.DesktopEnvironment;
    return environment.branding;
  }),
});

export const getWindowFullscreenState = DesktopIpc.makeSyncIpcMethod({
  channel: IpcChannels.GET_WINDOW_FULLSCREEN_STATE_CHANNEL,
  result: Schema.Boolean,
  handler: Effect.fn("desktop.ipc.window.getWindowFullscreenState")(function* () {
    const electronWindow = yield* ElectronWindow.ElectronWindow;
    const window = yield* electronWindow.currentMainOrFirst;
    return Option.isSome(window) && window.value.isFullScreen();
  }),
});

export const getLocalEnvironmentBootstraps = DesktopIpc.makeSyncIpcMethod({
  channel: IpcChannels.GET_LOCAL_ENVIRONMENT_BOOTSTRAPS_CHANNEL,
  result: Schema.Array(DesktopEnvironmentBootstrapSchema),
  handler: Effect.fn("desktop.ipc.window.getLocalEnvironmentBootstraps")(function* () {
    const pool = yield* DesktopBackendPool.DesktopBackendPool;
    const instances = yield* pool.list;
    const bootstraps: DesktopEnvironmentBootstrap[] = [];
    for (const instance of instances) {
      const isPrimary = instance.id === PRIMARY_LOCAL_ENVIRONMENT_ID;
      const config = yield* instance.currentConfig;
      const snapshot = yield* instance.snapshot;
      if (Option.isNone(config) || Option.isSome(config.value.preflightFailure)) {
        const fatalPreflight =
          Option.isSome(config) &&
          Option.isSome(config.value.preflightFailure) &&
          config.value.preflightFailure.value.fatal;
        const stoppedPreflight =
          Option.isSome(config) &&
          Option.isSome(config.value.preflightFailure) &&
          (!snapshot.desiredRunning || !snapshot.restartScheduled);
        if (isPrimary || fatalPreflight || stoppedPreflight) continue;
        bootstraps.push({
          id: instance.id,
          label: yield* instance.label,
          runningDistro: null,
          httpBaseUrl: null,
          wsBaseUrl: null,
        });
        continue;
      }
      const { bootstrap, httpBaseUrl } = config.value;
      const runningDistro = config.value.runningDistro ?? null;
      bootstraps.push({
        id: instance.id,
        label: runningDistro === null ? yield* instance.label : `WSL (${runningDistro})`,
        runningDistro,
        httpBaseUrl: httpBaseUrl.href,
        wsBaseUrl: toWebSocketBaseUrl(httpBaseUrl),
        ...(bootstrap.desktopBootstrapToken
          ? { bootstrapToken: bootstrap.desktopBootstrapToken }
          : {}),
      });
    }
    return bootstraps;
  }),
});

function extractWslDistroFromEnvironmentId(envId: string): string | null {
  if (!envId.startsWith(DesktopWslBackend.WSL_INSTANCE_ID_PREFIX)) {
    return null;
  }
  const suffix = envId.slice(DesktopWslBackend.WSL_INSTANCE_ID_PREFIX.length);
  return suffix === "default" || suffix.length === 0 ? null : suffix;
}

export const getLocalEnvironmentBearerToken = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.GET_LOCAL_ENVIRONMENT_BEARER_TOKEN_CHANNEL,
  payload: Schema.Void,
  result: Schema.String,
  handler: Effect.fn("desktop.ipc.window.getLocalEnvironmentBearerToken")(function* () {
    const localAuth = yield* DesktopLocalEnvironmentAuth.DesktopLocalEnvironmentAuth;
    return yield* localAuth.getBearerToken;
  }),
});

function resolvePickerTarget(options: { targetEnvironmentId?: string } | undefined) {
  const targetId = options?.targetEnvironmentId;
  const wslDistroFromTarget =
    targetId !== undefined && targetId.startsWith(DesktopWslBackend.WSL_INSTANCE_ID_PREFIX)
      ? extractWslDistroFromEnvironmentId(targetId)
      : null;
  const useWsl =
    targetId !== undefined &&
    targetId !== PRIMARY_LOCAL_ENVIRONMENT_ID &&
    targetId.startsWith(DesktopWslBackend.WSL_INSTANCE_ID_PREFIX);
  return { targetId, wslDistroFromTarget, useWsl };
}

export const pickFolder = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.PICK_FOLDER_CHANNEL,
  payload: Schema.UndefinedOr(PickFolderOptionsSchema),
  result: Schema.NullOr(Schema.String),
  handler: Effect.fn("desktop.ipc.window.pickFolder")(function* (options) {
    const dialog = yield* ElectronDialog.ElectronDialog;
    const electronWindow = yield* ElectronWindow.ElectronWindow;
    const environment = yield* DesktopEnvironment.DesktopEnvironment;
    const appSettings = yield* DesktopAppSettings.DesktopAppSettings;
    const wslEnvironment = yield* DesktopWslEnvironment.DesktopWslEnvironment;
    const { wslDistroFromTarget, useWsl } = resolvePickerTarget(options);
    const settings = yield* appSettings.get;
    const wslDistro = useWsl ? (wslDistroFromTarget ?? settings.wslDistro) : null;
    const defaultPath = useWsl
      ? Option.fromNullishOr(
          resolveWslPickFolderDefaultPath(
            options,
            { distro: wslDistro },
            yield* wslEnvironment.listDistros,
            Option.getOrNull(yield* wslEnvironment.getUserHome(wslDistro)),
          ),
        )
      : environment.resolvePickFolderDefaultPath(options);
    const selectedPath = yield* dialog.pickFolder({
      owner: yield* electronWindow.focusedMainOrFirst,
      defaultPath,
    });
    if (Option.isNone(selectedPath)) return null;
    if (!useWsl) return selectedPath.value;

    const linuxUncPath = wslUncPathToLinuxPath(selectedPath.value);
    if (linuxUncPath !== null) return linuxUncPath;
    const converted = yield* wslEnvironment.windowsToWslPath(
      extractDistroFromUncPath(selectedPath.value) ?? wslDistro,
      selectedPath.value,
    );
    return Option.getOrElse(converted, () => selectedPath.value);
  }),
});

export class SaveTextFileWriteError extends Schema.TaggedErrorClass<SaveTextFileWriteError>()(
  "SaveTextFileWriteError",
  {
    filePath: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Failed to write the saved text file at ${this.filePath}.`;
  }
}

export const saveTextFile = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.SAVE_TEXT_FILE_CHANNEL,
  payload: SaveTextFileOptionsSchema,
  result: Schema.Boolean,
  handler: Effect.fn("desktop.ipc.window.saveTextFile")(function* (options) {
    const dialog = yield* ElectronDialog.ElectronDialog;
    const electronWindow = yield* ElectronWindow.ElectronWindow;
    const selectedPath = yield* dialog.showSaveDialog({
      owner: yield* electronWindow.focusedMainOrFirst,
      defaultPath: Option.some(options.defaultFileName),
    });
    if (Option.isNone(selectedPath)) return false;

    const filePath = selectedPath.value;
    // Write beside the destination, then rename over it, so a failed write leaves any previous
    // file at that path intact. The temporary basename is kept short and fixed-length so long
    // export titles cannot exceed the filesystem's name limit.
    const temporaryPath = Path.join(Path.dirname(filePath), `.sparky-export-${randomUUID()}.tmp`);
    yield* Effect.tryPromise({
      try: async () => {
        try {
          // Carry over the existing destination's permission bits so overwriting an export does
          // not widen or narrow access to it.
          const existingMode = await Fs.stat(filePath).then(
            (stats) => stats.mode & 0o7777,
            () => null,
          );
          await Fs.writeFile(temporaryPath, options.contents, "utf8");
          if (existingMode !== null) {
            await Fs.chmod(temporaryPath, existingMode);
          }
          await Fs.rename(temporaryPath, filePath);
        } catch (error) {
          await Fs.rm(temporaryPath, { force: true }).catch(() => undefined);
          throw error;
        }
      },
      catch: (cause) => new SaveTextFileWriteError({ filePath, cause }),
    });
    return true;
  }),
});

export const pickFileOrFolder = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.PICK_FILE_OR_FOLDER_CHANNEL,
  payload: PickFileOrFolderOptionsSchema,
  result: Schema.NullOr(Schema.String),
  handler: Effect.fn("desktop.ipc.window.pickFileOrFolder")(function* (options) {
    const dialog = yield* ElectronDialog.ElectronDialog;
    const electronWindow = yield* ElectronWindow.ElectronWindow;
    const environment = yield* DesktopEnvironment.DesktopEnvironment;
    const appSettings = yield* DesktopAppSettings.DesktopAppSettings;
    const wslEnvironment = yield* DesktopWslEnvironment.DesktopWslEnvironment;
    const { wslDistroFromTarget, useWsl } = resolvePickerTarget(options);
    const settings = yield* appSettings.get;
    const wslDistro = useWsl ? (wslDistroFromTarget ?? settings.wslDistro) : null;
    const defaultPath = useWsl
      ? Option.fromNullishOr(
          resolveWslPickFolderDefaultPath(
            options,
            { distro: wslDistro },
            yield* wslEnvironment.listDistros,
            Option.getOrNull(yield* wslEnvironment.getUserHome(wslDistro)),
          ),
        )
      : environment.resolvePickFolderDefaultPath(options);
    const selectedPath = yield* dialog.pickFileOrFolder({
      owner: yield* electronWindow.focusedMainOrFirst,
      defaultPath,
      kind: options.kind,
    });
    if (Option.isNone(selectedPath)) return null;
    if (!useWsl) return selectedPath.value;
    const targetPath = yield* convertToTargetEnvironmentPath(selectedPath.value, wslDistro);
    return targetPath ?? selectedPath.value;
  }),
});

/**
 * Converts a local path into the form a WSL thread uses: a Linux path, not a
 * Windows path. Returns null when the path cannot be converted, so callers
 * never pass a Windows path on to a WSL thread by mistake.
 */
const convertToTargetEnvironmentPath = Effect.fn(
  "desktop.ipc.window.convertToTargetEnvironmentPath",
)(function* (localPath: string, wslDistro: string | null) {
  const linuxUncPath = wslUncPathToLinuxPath(localPath);
  if (linuxUncPath !== null) return linuxUncPath;
  const wslEnvironment = yield* DesktopWslEnvironment.DesktopWslEnvironment;
  const converted = yield* wslEnvironment.windowsToWslPath(
    extractDistroFromUncPath(localPath) ?? wslDistro,
    localPath,
  );
  return Option.getOrNull(converted);
});

const ResolveEnvironmentPathOptionsSchema = Schema.Struct({
  path: Schema.String,
  targetEnvironmentId: Schema.optionalKey(Schema.String),
});

/** Converts a dropped folder's local path for the environment a thread targets; null if it cannot be. */
export const resolveEnvironmentPath = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.RESOLVE_ENVIRONMENT_PATH_CHANNEL,
  payload: ResolveEnvironmentPathOptionsSchema,
  result: Schema.NullOr(Schema.String),
  handler: Effect.fn("desktop.ipc.window.resolveEnvironmentPath")(function* (input) {
    const { wslDistroFromTarget, useWsl } = resolvePickerTarget(input);
    if (!useWsl) return input.path;
    const appSettings = yield* DesktopAppSettings.DesktopAppSettings;
    const settings = yield* appSettings.get;
    return yield* convertToTargetEnvironmentPath(
      input.path,
      wslDistroFromTarget ?? settings.wslDistro,
    );
  }),
});

export const confirm = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.CONFIRM_CHANNEL,
  payload: Schema.String,
  result: Schema.Boolean,
  handler: Effect.fn("desktop.ipc.window.confirm")(function* (message) {
    const dialog = yield* ElectronDialog.ElectronDialog;
    const electronWindow = yield* ElectronWindow.ElectronWindow;
    return yield* electronWindow.focusedMainOrFirst.pipe(
      Effect.flatMap((owner) => dialog.confirm({ owner, message })),
    );
  }),
});

export const setTheme = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.SET_THEME_CHANNEL,
  payload: DesktopThemeSchema,
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.window.setTheme")(function* (theme) {
    const electronTheme = yield* ElectronTheme.ElectronTheme;
    yield* electronTheme.setSource(theme);
  }),
});

export const showContextMenu = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.CONTEXT_MENU_CHANNEL,
  payload: ContextMenuInput,
  result: Schema.NullOr(Schema.String),
  handler: Effect.fn("desktop.ipc.window.showContextMenu")(function* (input) {
    const electronMenu = yield* ElectronMenu.ElectronMenu;
    const electronWindow = yield* ElectronWindow.ElectronWindow;
    const window = yield* electronWindow.focusedMainOrFirst;
    if (Option.isNone(window)) {
      return null;
    }

    const selectedItemId = yield* electronMenu.showContextMenu({
      window: window.value,
      items: input.items,
      position: Option.fromNullishOr(input.position),
    });
    return Option.getOrNull(selectedItemId);
  }),
});

export const openExternal = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.OPEN_EXTERNAL_CHANNEL,
  payload: Schema.String,
  result: Schema.Boolean,
  handler: Effect.fn("desktop.ipc.window.openExternal")(function* (url) {
    const shell = yield* ElectronShell.ElectronShell;
    return yield* shell.openExternal(url);
  }),
});

export const showNotification = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.SHOW_NOTIFICATION_CHANNEL,
  payload: DesktopNotificationInputSchema,
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.window.showNotification")(function* (input) {
    const notification = yield* ElectronNotification.ElectronNotification;
    yield* notification.show(input);
  }),
});

export const takeNotificationActivations = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.TAKE_NOTIFICATION_ACTIVATIONS_CHANNEL,
  payload: Schema.Void,
  result: Schema.Array(ScopedThreadRef),
  handler: Effect.fn("desktop.ipc.window.takeNotificationActivations")(function* () {
    const notification = yield* ElectronNotification.ElectronNotification;
    return yield* notification.takePendingActivations;
  }),
});

export const setAppBadge = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.SET_APP_BADGE_CHANNEL,
  payload: DesktopAppBadgeInputSchema,
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.window.setAppBadge")(function* (input) {
    const notification = yield* ElectronNotification.ElectronNotification;
    yield* notification.setBadge(input);
  }),
});
