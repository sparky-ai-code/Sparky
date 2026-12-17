import type {
  DesktopBridge,
  DesktopPreviewPointerEvent,
  DesktopPreviewRecordingFrame,
  DesktopPreviewTabState,
  PickFolderOptions,
} from "@sparky/contracts";
import { contextBridge, ipcRenderer, webUtils } from "electron";

import * as IpcChannels from "./ipc/channels.ts";

type PickFileOrFolderOptions = PickFolderOptions & {
  kind: "file" | "folder";
};

type GitHubCliStatus = {
  installed: boolean;
  version: string | null;
  auth: "authenticated" | "unauthenticated" | "unknown";
  account: string | null;
  detail: string | null;
};

type GitHubRepository = {
  nameWithOwner: string;
  url: string;
  isPrivate: boolean | null;
  isLocal: boolean;
  updatedAt: string | null;
};

type GitHubPullRequest = {
  number: number;
  title: string;
  url: string;
  state: string;
  isDraft: boolean;
  headRefName: string;
  baseRefName: string;
  updatedAt: string;
  createdAt: string;
  authorLogin: string | null;
  reviewDecision: string | null;
  mergeable: string | null;
  mergeStateStatus: string | null;
  additions: number;
  deletions: number;
  changedFiles: number;
  body: string | null;
  commentsCount: number;
  reviewsCount: number;
  checksCount: number;
  failedChecksCount: number;
  reviewers: string[];
  labels: string[];
};

type GitHubRepositoryListResult = {
  repositories: GitHubRepository[];
  error: string | null;
};

type GitHubPullRequestListResult = {
  repository: string;
  pullRequests: GitHubPullRequest[];
  error: string | null;
};

type GitHubPullRequestDetailResult = {
  pullRequest: GitHubPullRequest | null;
  error: string | null;
};

type GitHubPullRequestCommentsResult = {
  comments: Array<{
    id: string;
    kind: "conversation" | "review" | "inline";
    authorLogin: string | null;
    body: string;
    createdAt: string | null;
    url: string | null;
    path: string | null;
    line: number | null;
  }>;
  error: string | null;
};

type GitHubPullRequestDiffResult = {
  diff: string | null;
  headSha: string | null;
  error: string | null;
};

type GitHubPullRequestUpdateResult = {
  error: string | null;
};

type GitHubPullRequestReviewFinding = {
  path: string;
  line: number;
  severity: "critical" | "high" | "medium" | "low";
  title: string;
  body: string;
};

type GitHubPullRequestReviewResult = {
  submittedComments: number;
  skippedComments: number;
  error: string | null;
};

type GitHubPluginSyncResult = {
  connected: boolean;
  error: string | null;
};

type ExtendedDesktopBridge = DesktopBridge & {
  pickFileOrFolder: (options: PickFileOrFolderOptions) => Promise<string | null>;
  /** Absolute local path for a File dropped into the renderer (Electron webUtils). */
  getPathForFile: (file: File) => string;
  /** Converts a local path into the form the target environment uses; null if it cannot be converted. */
  resolveEnvironmentPath: (input: {
    path: string;
    targetEnvironmentId?: string;
  }) => Promise<string | null>;
  getGitHubCliStatus: () => Promise<GitHubCliStatus>;
  installGitHubCli: () => Promise<GitHubCliStatus>;
  startGitHubCliAuth: () => Promise<GitHubCliStatus>;
  disconnectGitHub: () => Promise<GitHubCliStatus>;
  syncGitHubPluginConnection: (input: { sessionToken: string }) => Promise<GitHubPluginSyncResult>;
  listGitHubRepositories: (input: { cwds: string[] }) => Promise<GitHubRepositoryListResult>;
  listGitHubPullRequests: (input: {
    repository: string;
    scope: "all" | "authored";
  }) => Promise<GitHubPullRequestListResult>;
  getGitHubPullRequest: (input: {
    repository: string;
    number: number;
  }) => Promise<GitHubPullRequestDetailResult>;
  getGitHubPullRequestComments: (input: {
    repository: string;
    number: number;
  }) => Promise<GitHubPullRequestCommentsResult>;
  getGitHubPullRequestDiff: (input: {
    repository: string;
    number: number;
  }) => Promise<GitHubPullRequestDiffResult>;
  updateGitHubPullRequest: (input: {
    repository: string;
    number: number;
    action: "merge" | "squash" | "close";
  }) => Promise<GitHubPullRequestUpdateResult>;
  postGitHubPullRequestReview: (input: {
    repository: string;
    number: number;
    expectedHeadSha: string;
    summary: string;
    findings: GitHubPullRequestReviewFinding[];
  }) => Promise<GitHubPullRequestReviewResult>;
};

function unwrapEnsureSshEnvironmentResult(result: unknown) {
  if (
    typeof result === "object" &&
    result !== null &&
    "type" in result &&
    result.type === IpcChannels.SSH_PASSWORD_PROMPT_CANCELLED_RESULT
  ) {
    const message =
      "message" in result && typeof result.message === "string"
        ? result.message
        : "SSH authentication cancelled.";
    throw new Error(message);
  }
  return result as Awaited<ReturnType<DesktopBridge["ensureSshEnvironment"]>>;
}

contextBridge.exposeInMainWorld("desktopBridge", {
  isOfflineDictationAvailable: () => ipcRenderer.invoke(IpcChannels.VOICE_READY_CHANNEL),
  transcribeOfflineDictation: (pcm16: ArrayBuffer) =>
    ipcRenderer.invoke(IpcChannels.VOICE_TRANSCRIBE_CHANNEL, pcm16),
  cancelOfflineDictation: () => ipcRenderer.invoke(IpcChannels.VOICE_CANCEL_CHANNEL),
  getAppBranding: () => {
    const result = ipcRenderer.sendSync(IpcChannels.GET_APP_BRANDING_CHANNEL);
    if (typeof result !== "object" || result === null) {
      return null;
    }
    return result as ReturnType<DesktopBridge["getAppBranding"]>;
  },
  getLocalEnvironmentBootstraps: () => {
    const result = ipcRenderer.sendSync(IpcChannels.GET_LOCAL_ENVIRONMENT_BOOTSTRAPS_CHANNEL);
    if (!Array.isArray(result)) {
      return [];
    }
    return result as ReturnType<DesktopBridge["getLocalEnvironmentBootstraps"]>;
  },
  getLocalEnvironmentBearerToken: () =>
    ipcRenderer.invoke(IpcChannels.GET_LOCAL_ENVIRONMENT_BEARER_TOKEN_CHANNEL),
  getAccountSessionToken: () => ipcRenderer.invoke(IpcChannels.GET_ACCOUNT_SESSION_TOKEN_CHANNEL),
  setAccountSessionToken: (token) =>
    ipcRenderer.invoke(IpcChannels.SET_ACCOUNT_SESSION_TOKEN_CHANNEL, token),
  getOrCreatePluginInstallationId: (candidate) =>
    ipcRenderer.invoke(IpcChannels.GET_OR_CREATE_PLUGIN_INSTALLATION_ID_CHANNEL, candidate),
  getClientSettings: () => ipcRenderer.invoke(IpcChannels.GET_CLIENT_SETTINGS_CHANNEL),
  setClientSettings: (settings) =>
    ipcRenderer.invoke(IpcChannels.SET_CLIENT_SETTINGS_CHANNEL, settings),
  getConnectionCatalog: () => ipcRenderer.invoke(IpcChannels.GET_CONNECTION_CATALOG_CHANNEL),
  setConnectionCatalog: (catalog) =>
    ipcRenderer.invoke(IpcChannels.SET_CONNECTION_CATALOG_CHANNEL, catalog),
  clearConnectionCatalog: () => ipcRenderer.invoke(IpcChannels.CLEAR_CONNECTION_CATALOG_CHANNEL),
  discoverSshHosts: () => ipcRenderer.invoke(IpcChannels.DISCOVER_SSH_HOSTS_CHANNEL),
  ensureSshEnvironment: async (target, options) =>
    unwrapEnsureSshEnvironmentResult(
      await ipcRenderer.invoke(IpcChannels.ENSURE_SSH_ENVIRONMENT_CHANNEL, {
        target,
        ...(options === undefined ? {} : { options }),
      }),
    ),
  disconnectSshEnvironment: (target) =>
    ipcRenderer.invoke(IpcChannels.DISCONNECT_SSH_ENVIRONMENT_CHANNEL, target),
  fetchSshEnvironmentDescriptor: (httpBaseUrl) =>
    ipcRenderer.invoke(IpcChannels.FETCH_SSH_ENVIRONMENT_DESCRIPTOR_CHANNEL, { httpBaseUrl }),
  bootstrapSshBearerSession: (httpBaseUrl, credential) =>
    ipcRenderer.invoke(IpcChannels.BOOTSTRAP_SSH_BEARER_SESSION_CHANNEL, {
      httpBaseUrl,
      credential,
    }),
  fetchSshSessionState: (httpBaseUrl, bearerToken) =>
    ipcRenderer.invoke(IpcChannels.FETCH_SSH_SESSION_STATE_CHANNEL, { httpBaseUrl, bearerToken }),
  issueSshWebSocketTicket: (httpBaseUrl, bearerToken) =>
    ipcRenderer.invoke(IpcChannels.ISSUE_SSH_WEBSOCKET_TOKEN_CHANNEL, { httpBaseUrl, bearerToken }),
  onSshPasswordPrompt: (listener) => {
    const wrappedListener = (_event: Electron.IpcRendererEvent, request: unknown) => {
      if (typeof request !== "object" || request === null) return;
      listener(request as Parameters<typeof listener>[0]);
    };

    ipcRenderer.on(IpcChannels.SSH_PASSWORD_PROMPT_CHANNEL, wrappedListener);
    return () => {
      ipcRenderer.removeListener(IpcChannels.SSH_PASSWORD_PROMPT_CHANNEL, wrappedListener);
    };
  },
  resolveSshPasswordPrompt: (requestId, password) =>
    ipcRenderer.invoke(IpcChannels.RESOLVE_SSH_PASSWORD_PROMPT_CHANNEL, { requestId, password }),
  getServerExposureState: () => ipcRenderer.invoke(IpcChannels.GET_SERVER_EXPOSURE_STATE_CHANNEL),
  setServerExposureMode: (mode) =>
    ipcRenderer.invoke(IpcChannels.SET_SERVER_EXPOSURE_MODE_CHANNEL, mode),
  setTailscaleServeEnabled: (input) =>
    ipcRenderer.invoke(IpcChannels.SET_TAILSCALE_SERVE_ENABLED_CHANNEL, input),
  getAdvertisedEndpoints: () => ipcRenderer.invoke(IpcChannels.GET_ADVERTISED_ENDPOINTS_CHANNEL),
  getGitHubCliStatus: () => ipcRenderer.invoke(IpcChannels.GITHUB_CLI_STATUS_CHANNEL),
  installGitHubCli: () => ipcRenderer.invoke(IpcChannels.GITHUB_CLI_INSTALL_CHANNEL),
  startGitHubCliAuth: () => ipcRenderer.invoke(IpcChannels.GITHUB_CLI_AUTH_CHANNEL),
  disconnectGitHub: () => ipcRenderer.invoke(IpcChannels.GITHUB_AUTH_DISCONNECT_CHANNEL),
  syncGitHubPluginConnection: (input) =>
    ipcRenderer.invoke(IpcChannels.GITHUB_PLUGIN_SYNC_CHANNEL, input),
  listGitHubRepositories: (input) =>
    ipcRenderer.invoke(IpcChannels.GITHUB_CLI_LIST_REPOSITORIES_CHANNEL, input),
  listGitHubPullRequests: (input) =>
    ipcRenderer.invoke(IpcChannels.GITHUB_CLI_LIST_PULL_REQUESTS_CHANNEL, input),
  getGitHubPullRequest: (input) =>
    ipcRenderer.invoke(IpcChannels.GITHUB_CLI_GET_PULL_REQUEST_CHANNEL, input),
  getGitHubPullRequestComments: (input) =>
    ipcRenderer.invoke(IpcChannels.GITHUB_CLI_GET_PULL_REQUEST_COMMENTS_CHANNEL, input),
  getGitHubPullRequestDiff: (input) =>
    ipcRenderer.invoke(IpcChannels.GITHUB_CLI_GET_PULL_REQUEST_DIFF_CHANNEL, input),
  updateGitHubPullRequest: (input) =>
    ipcRenderer.invoke(IpcChannels.GITHUB_CLI_UPDATE_PULL_REQUEST_CHANNEL, input),
  postGitHubPullRequestReview: (input) =>
    ipcRenderer.invoke(IpcChannels.GITHUB_CLI_POST_PULL_REQUEST_REVIEW_CHANNEL, input),
  getWslState: () => ipcRenderer.invoke(IpcChannels.GET_WSL_STATE_CHANNEL),
  setWslBackendEnabled: (enabled) =>
    ipcRenderer.invoke(IpcChannels.SET_WSL_BACKEND_ENABLED_CHANNEL, enabled),
  setWslDistro: (distro) => ipcRenderer.invoke(IpcChannels.SET_WSL_DISTRO_CHANNEL, distro),
  setWslOnly: (enabled) => ipcRenderer.invoke(IpcChannels.SET_WSL_ONLY_CHANNEL, enabled),
  pickFolder: (options) => ipcRenderer.invoke(IpcChannels.PICK_FOLDER_CHANNEL, options),
  pickFileOrFolder: (options) =>
    ipcRenderer.invoke(IpcChannels.PICK_FILE_OR_FOLDER_CHANNEL, options),
  getPathForFile: (file) => webUtils.getPathForFile(file),
  resolveEnvironmentPath: (input) =>
    ipcRenderer.invoke(IpcChannels.RESOLVE_ENVIRONMENT_PATH_CHANNEL, input),
  saveTextFile: (options) => ipcRenderer.invoke(IpcChannels.SAVE_TEXT_FILE_CHANNEL, options),
  confirm: (message) => ipcRenderer.invoke(IpcChannels.CONFIRM_CHANNEL, message),
  setTheme: (theme) => ipcRenderer.invoke(IpcChannels.SET_THEME_CHANNEL, theme),
  showContextMenu: (items, position) =>
    ipcRenderer.invoke(IpcChannels.CONTEXT_MENU_CHANNEL, {
      items,
      ...(position === undefined ? {} : { position }),
    }),
  openExternal: (url: string) => ipcRenderer.invoke(IpcChannels.OPEN_EXTERNAL_CHANNEL, url),
  onClerkCallback: (listener: (url: string) => void) => {
    const wrappedListener = (_event: Electron.IpcRendererEvent, url: unknown) => {
      if (typeof url === "string") listener(url);
    };
    ipcRenderer.on(IpcChannels.CLERK_CALLBACK_CHANNEL, wrappedListener);
    return () => ipcRenderer.removeListener(IpcChannels.CLERK_CALLBACK_CHANNEL, wrappedListener);
  },
  showNotification: (input) => ipcRenderer.invoke(IpcChannels.SHOW_NOTIFICATION_CHANNEL, input),
  setAppBadge: (input) => ipcRenderer.invoke(IpcChannels.SET_APP_BADGE_CHANNEL, input),
  takeNotificationActivations: () =>
    ipcRenderer.invoke(IpcChannels.TAKE_NOTIFICATION_ACTIVATIONS_CHANNEL),
  onNotificationActivated: (listener) => {
    // Nudge only: the renderer calls takeNotificationActivations for the threads.
    const wrappedListener = () => listener();
    ipcRenderer.on(IpcChannels.NOTIFICATION_ACTIVATED_CHANNEL, wrappedListener);
    return () =>
      ipcRenderer.removeListener(IpcChannels.NOTIFICATION_ACTIVATED_CHANNEL, wrappedListener);
  },
  onMenuAction: (listener) => {
    const wrappedListener = (_event: Electron.IpcRendererEvent, action: unknown) => {
      if (typeof action !== "string") return;
      listener(action as Parameters<typeof listener>[0]);
    };
    ipcRenderer.on(IpcChannels.MENU_ACTION_CHANNEL, wrappedListener);
    return () => ipcRenderer.removeListener(IpcChannels.MENU_ACTION_CHANNEL, wrappedListener);
  },
  getWindowFullscreenState: () =>
    ipcRenderer.sendSync(IpcChannels.GET_WINDOW_FULLSCREEN_STATE_CHANNEL) === true,
  onWindowFullscreenStateChange: (listener) => {
    const wrappedListener = (_event: Electron.IpcRendererEvent, fullscreen: unknown) => {
      if (typeof fullscreen !== "boolean") return;
      listener(fullscreen);
    };
    ipcRenderer.on(IpcChannels.WINDOW_FULLSCREEN_STATE_CHANNEL, wrappedListener);
    return () =>
      ipcRenderer.removeListener(IpcChannels.WINDOW_FULLSCREEN_STATE_CHANNEL, wrappedListener);
  },
  getUpdateState: () => ipcRenderer.invoke(IpcChannels.UPDATE_GET_STATE_CHANNEL),
  setUpdateChannel: (channel) =>
    ipcRenderer.invoke(IpcChannels.UPDATE_SET_CHANNEL_CHANNEL, channel),
  checkForUpdate: () => ipcRenderer.invoke(IpcChannels.UPDATE_CHECK_CHANNEL),
  downloadUpdate: () => ipcRenderer.invoke(IpcChannels.UPDATE_DOWNLOAD_CHANNEL),
  installUpdate: () => ipcRenderer.invoke(IpcChannels.UPDATE_INSTALL_CHANNEL),
  onUpdateState: (listener) => {
    const wrappedListener = (_event: Electron.IpcRendererEvent, state: unknown) => {
      if (typeof state !== "object" || state === null) return;
      listener(state as Parameters<typeof listener>[0]);
    };
    ipcRenderer.on(IpcChannels.UPDATE_STATE_CHANNEL, wrappedListener);
    return () => ipcRenderer.removeListener(IpcChannels.UPDATE_STATE_CHANNEL, wrappedListener);
  },
  preview: {
    createTab: (tabId) => ipcRenderer.invoke(IpcChannels.PREVIEW_CREATE_TAB_CHANNEL, { tabId }),
    closeTab: (tabId) => ipcRenderer.invoke(IpcChannels.PREVIEW_CLOSE_TAB_CHANNEL, { tabId }),
    registerWebview: (tabId, webContentsId) =>
      ipcRenderer.invoke(IpcChannels.PREVIEW_REGISTER_WEBVIEW_CHANNEL, { tabId, webContentsId }),
    navigate: (tabId, url) =>
      ipcRenderer.invoke(IpcChannels.PREVIEW_NAVIGATE_CHANNEL, { tabId, url }),
    goBack: (tabId) => ipcRenderer.invoke(IpcChannels.PREVIEW_GO_BACK_CHANNEL, { tabId }),
    goForward: (tabId) => ipcRenderer.invoke(IpcChannels.PREVIEW_GO_FORWARD_CHANNEL, { tabId }),
    refresh: (tabId) => ipcRenderer.invoke(IpcChannels.PREVIEW_REFRESH_CHANNEL, { tabId }),
    zoomIn: (tabId) => ipcRenderer.invoke(IpcChannels.PREVIEW_ZOOM_IN_CHANNEL, { tabId }),
    zoomOut: (tabId) => ipcRenderer.invoke(IpcChannels.PREVIEW_ZOOM_OUT_CHANNEL, { tabId }),
    resetZoom: (tabId) => ipcRenderer.invoke(IpcChannels.PREVIEW_RESET_ZOOM_CHANNEL, { tabId }),
    hardReload: (tabId) => ipcRenderer.invoke(IpcChannels.PREVIEW_HARD_RELOAD_CHANNEL, { tabId }),
    openDevTools: (tabId) =>
      ipcRenderer.invoke(IpcChannels.PREVIEW_OPEN_DEVTOOLS_CHANNEL, { tabId }),
    clearCookies: () => ipcRenderer.invoke(IpcChannels.PREVIEW_CLEAR_COOKIES_CHANNEL),
    clearCache: () => ipcRenderer.invoke(IpcChannels.PREVIEW_CLEAR_CACHE_CHANNEL),
    getPreviewConfig: (environmentId) =>
      ipcRenderer.invoke(IpcChannels.PREVIEW_GET_CONFIG_CHANNEL, { environmentId }),
    setAnnotationTheme: (theme) =>
      ipcRenderer.invoke(IpcChannels.PREVIEW_SET_ANNOTATION_THEME_CHANNEL, { theme }),
    pickElement: (tabId) => ipcRenderer.invoke(IpcChannels.PREVIEW_PICK_ELEMENT_CHANNEL, { tabId }),
    cancelPickElement: (tabId) =>
      ipcRenderer.invoke(IpcChannels.PREVIEW_CANCEL_PICK_ELEMENT_CHANNEL, { tabId }),
    captureScreenshot: (tabId) =>
      ipcRenderer.invoke(IpcChannels.PREVIEW_CAPTURE_SCREENSHOT_CHANNEL, { tabId }),
    revealArtifact: (path) =>
      ipcRenderer.invoke(IpcChannels.PREVIEW_REVEAL_ARTIFACT_CHANNEL, { path }),
    copyArtifactToClipboard: (path) =>
      ipcRenderer.invoke(IpcChannels.PREVIEW_COPY_ARTIFACT_CHANNEL, { path }),
    recording: {
      startScreencast: (tabId) =>
        ipcRenderer.invoke(IpcChannels.PREVIEW_RECORDING_START_CHANNEL, { tabId }),
      stopScreencast: (tabId) =>
        ipcRenderer.invoke(IpcChannels.PREVIEW_RECORDING_STOP_CHANNEL, { tabId }),
      save: (tabId, mimeType, data) =>
        ipcRenderer.invoke(IpcChannels.PREVIEW_RECORDING_SAVE_CHANNEL, { tabId, mimeType, data }),
      onFrame: (listener) => {
        const wrappedListener = (_event: Electron.IpcRendererEvent, frame: unknown) => {
          if (typeof frame !== "object" || frame === null) return;
          listener(frame as DesktopPreviewRecordingFrame);
        };
        ipcRenderer.on(IpcChannels.PREVIEW_RECORDING_FRAME_CHANNEL, wrappedListener);
        return () =>
          ipcRenderer.removeListener(IpcChannels.PREVIEW_RECORDING_FRAME_CHANNEL, wrappedListener);
      },
    },
    automation: {
      status: (tabId) =>
        ipcRenderer.invoke(IpcChannels.PREVIEW_AUTOMATION_STATUS_CHANNEL, { tabId }),
      snapshot: (tabId) =>
        ipcRenderer.invoke(IpcChannels.PREVIEW_AUTOMATION_SNAPSHOT_CHANNEL, { tabId }),
      click: (tabId, input) =>
        ipcRenderer.invoke(IpcChannels.PREVIEW_AUTOMATION_CLICK_CHANNEL, { tabId, input }),
      type: (tabId, input) =>
        ipcRenderer.invoke(IpcChannels.PREVIEW_AUTOMATION_TYPE_CHANNEL, { tabId, input }),
      press: (tabId, input) =>
        ipcRenderer.invoke(IpcChannels.PREVIEW_AUTOMATION_PRESS_CHANNEL, { tabId, input }),
      scroll: (tabId, input) =>
        ipcRenderer.invoke(IpcChannels.PREVIEW_AUTOMATION_SCROLL_CHANNEL, { tabId, input }),
      evaluate: (tabId, input) =>
        ipcRenderer.invoke(IpcChannels.PREVIEW_AUTOMATION_EVALUATE_CHANNEL, { tabId, input }),
      waitFor: (tabId, input) =>
        ipcRenderer.invoke(IpcChannels.PREVIEW_AUTOMATION_WAIT_FOR_CHANNEL, { tabId, input }),
    },
    onStateChange: (listener) => {
      const wrappedListener = (
        _event: Electron.IpcRendererEvent,
        tabId: unknown,
        state: unknown,
      ) => {
        if (typeof tabId !== "string" || typeof state !== "object" || state === null) return;
        listener(tabId, state as DesktopPreviewTabState);
      };
      ipcRenderer.on(IpcChannels.PREVIEW_STATE_CHANGE_CHANNEL, wrappedListener);
      return () =>
        ipcRenderer.removeListener(IpcChannels.PREVIEW_STATE_CHANGE_CHANNEL, wrappedListener);
    },
    onPointerEvent: (listener) => {
      const wrappedListener = (_event: Electron.IpcRendererEvent, pointerEvent: unknown) => {
        if (typeof pointerEvent !== "object" || pointerEvent === null) return;
        listener(pointerEvent as DesktopPreviewPointerEvent);
      };
      ipcRenderer.on(IpcChannels.PREVIEW_POINTER_EVENT_CHANNEL, wrappedListener);
      return () =>
        ipcRenderer.removeListener(IpcChannels.PREVIEW_POINTER_EVENT_CHANNEL, wrappedListener);
    },
  },
} satisfies ExtendedDesktopBridge);
