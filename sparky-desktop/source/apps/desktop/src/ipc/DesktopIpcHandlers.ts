import * as Effect from "effect/Effect";

import { DesktopEnvironment } from "../app/DesktopEnvironment.ts";
import { installVoiceIpc } from "../voice/installVoiceIpc.ts";
import * as DesktopIpc from "./DesktopIpc.ts";
import { getClientSettings, setClientSettings } from "./methods/clientSettings.ts";
import {
  getAccountSessionToken,
  getOrCreatePluginInstallationId,
  setAccountSessionToken,
} from "./methods/accountSession.ts";
import {
  clearConnectionCatalog,
  getConnectionCatalog,
  setConnectionCatalog,
} from "./methods/connectionCatalog.ts";
import * as GitHubCliIpc from "./methods/githubCli.ts";
import { getPullRequestDiffMethod } from "./methods/githubPullRequestDiff.ts";
import { syncGitHubPluginConnectionMethod } from "./methods/githubPluginSync.ts";
import {
  getAdvertisedEndpoints,
  getServerExposureState,
  setServerExposureMode,
  setTailscaleServeEnabled,
} from "./methods/serverExposure.ts";
import {
  bootstrapSshBearerSession,
  disconnectSshEnvironment,
  discoverSshHosts,
  ensureSshEnvironment,
  fetchSshEnvironmentDescriptor,
  fetchSshSessionState,
  issueSshWebSocketTicket,
  resolveSshPasswordPrompt,
} from "./methods/sshEnvironment.ts";
import {
  checkForUpdate,
  downloadUpdate,
  getUpdateState,
  installUpdate,
  setUpdateChannel,
} from "./methods/updates.ts";
import {
  confirm,
  getAppBranding,
  getLocalEnvironmentBootstraps,
  getLocalEnvironmentBearerToken,
  getWindowFullscreenState,
  openExternal,
  pickFileOrFolder,
  pickFolder,
  resolveEnvironmentPath,
  saveTextFile,
  setAppBadge,
  setTheme,
  takeNotificationActivations,
  showContextMenu,
  showNotification,
} from "./methods/window.ts";
import * as PreviewIpc from "./methods/preview.ts";
import { getWslState, setWslBackendEnabled, setWslDistro, setWslOnly } from "./methods/wsl.ts";

export const installDesktopIpcHandlers = Effect.fn("desktop.ipc.installHandlers")(function* () {
  const ipc = yield* DesktopIpc.DesktopIpc;
  yield* PreviewIpc.installPreviewEventForwarding();
  const environment = yield* DesktopEnvironment;
  yield* installVoiceIpc(environment.isDevelopment);

  yield* ipc.handleSync(getAppBranding);
  yield* ipc.handleSync(getWindowFullscreenState);
  yield* ipc.handleSync(getLocalEnvironmentBootstraps);
  yield* ipc.handle(getLocalEnvironmentBearerToken);
  yield* ipc.handle(getAccountSessionToken);
  yield* ipc.handle(setAccountSessionToken);
  yield* ipc.handle(getOrCreatePluginInstallationId);

  yield* ipc.handle(getClientSettings);
  yield* ipc.handle(setClientSettings);
  yield* ipc.handle(getConnectionCatalog);
  yield* ipc.handle(setConnectionCatalog);
  yield* ipc.handle(clearConnectionCatalog);

  yield* ipc.handle(discoverSshHosts);
  yield* ipc.handle(ensureSshEnvironment);
  yield* ipc.handle(disconnectSshEnvironment);
  yield* ipc.handle(fetchSshEnvironmentDescriptor);
  yield* ipc.handle(bootstrapSshBearerSession);
  yield* ipc.handle(fetchSshSessionState);
  yield* ipc.handle(issueSshWebSocketTicket);
  yield* ipc.handle(resolveSshPasswordPrompt);

  yield* ipc.handle(getServerExposureState);
  yield* ipc.handle(setServerExposureMode);
  yield* ipc.handle(setTailscaleServeEnabled);
  yield* ipc.handle(getAdvertisedEndpoints);

  yield* ipc.handle(getWslState);
  yield* ipc.handle(setWslBackendEnabled);
  yield* ipc.handle(setWslDistro);
  yield* ipc.handle(setWslOnly);

  yield* ipc.handle(GitHubCliIpc.getStatus);
  yield* ipc.handle(GitHubCliIpc.install);
  yield* ipc.handle(GitHubCliIpc.startAuth);
  yield* ipc.handle(GitHubCliIpc.disconnect);
  yield* ipc.handle(syncGitHubPluginConnectionMethod);
  yield* ipc.handle(GitHubCliIpc.listRepositoriesMethod);
  yield* ipc.handle(GitHubCliIpc.list);
  yield* ipc.handle(GitHubCliIpc.getPullRequestMethod);
  yield* ipc.handle(GitHubCliIpc.getPullRequestCommentsMethod);
  yield* ipc.handle(GitHubCliIpc.updatePullRequestMethod);
  yield* ipc.handle(GitHubCliIpc.postPullRequestReviewMethod);
  yield* ipc.handle(getPullRequestDiffMethod);

  yield* ipc.handle(pickFolder);
  yield* ipc.handle(pickFileOrFolder);
  yield* ipc.handle(resolveEnvironmentPath);
  yield* ipc.handle(saveTextFile);
  yield* ipc.handle(confirm);
  yield* ipc.handle(setTheme);
  yield* ipc.handle(showContextMenu);
  yield* ipc.handle(openExternal);
  yield* ipc.handle(showNotification);
  yield* ipc.handle(setAppBadge);
  yield* ipc.handle(takeNotificationActivations);
  yield* ipc.handle(getUpdateState);
  yield* ipc.handle(setUpdateChannel);
  yield* ipc.handle(downloadUpdate);
  yield* ipc.handle(installUpdate);
  yield* ipc.handle(checkForUpdate);
  for (const previewMethod of PreviewIpc.methods) {
    yield* ipc.handle(previewMethod);
  }
});
