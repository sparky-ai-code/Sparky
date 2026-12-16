import { Link } from "@tanstack/react-router";
import { useCallback, useMemo, useState } from "react";
import { useAtomValue } from "@effect/atom-react";
import { type DesktopUpdateChannel, ProviderDriverKind } from "@sparky/contracts";
import { DEFAULT_UNIFIED_SETTINGS } from "@sparky/contracts/settings";
import { createModelSelection } from "@sparky/shared/model";
import * as Duration from "effect/Duration";
import * as Equal from "effect/Equal";
import { APP_VERSION, HOSTED_APP_CHANNEL, HOSTED_APP_CHANNEL_LABEL } from "../../branding";
import {
  canCheckForUpdate,
  getDesktopUpdateButtonTooltip,
  getDesktopUpdateInstallConfirmationMessage,
  isDesktopUpdateButtonDisabled,
  resolveDesktopUpdateButtonAction,
} from "../../components/desktopUpdate.logic";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { TraitsPicker } from "../chat/TraitsPicker";
import { isElectron } from "../../env";
import { buildHostedChannelSelectionUrl, type HostedAppChannel } from "../../hostedPairing";
import { useTheme } from "../../hooks/useTheme";
import {
  useClientSettings,
  useClientSettingsHydrated,
  usePrimarySettings,
  useUpdateClientSettings,
  useUpdatePrimarySettings,
} from "../../hooks/useSettings";
import { useDesktopUpdateState } from "../../state/desktopUpdate";
import {
  getCustomModelOptionsByInstance,
  resolveAppModelSelectionState,
} from "../../modelSelection";
import {
  applyProviderInstanceSettings,
  deriveProviderInstanceEntries,
  sortProviderInstanceEntries,
} from "../../providerInstances";
import { ensureLocalApi, readLocalApi } from "../../localApi";
import { primaryServerObservabilityAtom, primaryServerProvidersAtom } from "../../state/server";
import { Button } from "../ui/button";
import { DraftInput } from "../ui/draft-input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { ConnectionRecoverySection } from "./ConnectionRecoverySection";
import { formatDiagnosticsDescription } from "./SettingsPanels.logic";
import {
  SettingResetButton,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "./settingsLayout";

const THEME_OPTIONS = [
  {
    value: "system",
    label: "System",
  },
  {
    value: "light",
    label: "Light",
  },
  {
    value: "dark",
    label: "Dark",
  },
] as const;

// Stored values stay "vertical" (Full) and "horizontal" (Focused).
const SIDEBAR_LAYOUT_OPTIONS = [
  {
    value: "vertical",
    label: "Full",
  },
  {
    value: "horizontal",
    label: "Focused",
  },
] as const;

const TIMESTAMP_FORMAT_LABELS = {
  locale: "System default",
  "12-hour": "12-hour",
  "24-hour": "24-hour",
} as const;

const STREAMING_TEXT_ANIMATION_OPTIONS = [
  { value: "lift", label: "Fade + lift" },
  { value: "words", label: "Word dissolve" },
] as const;

const DEFAULT_DRIVER_KIND = ProviderDriverKind.make("sparky");

function AboutVersionTitle() {
  return (
    <span className="inline-flex items-center gap-2">
      <span>Version</span>
      <code className="text-[11px] font-medium text-muted-foreground">{APP_VERSION}</code>
    </span>
  );
}

function AboutVersionSection() {
  const updateState = useDesktopUpdateState();
  const [isChangingUpdateChannel, setIsChangingUpdateChannel] = useState(false);

  const hasDesktopBridge = typeof window !== "undefined" && Boolean(window.desktopBridge);
  const selectedUpdateChannel = updateState?.channel ?? "latest";
  const selectedHostedAppChannel = hasDesktopBridge ? null : HOSTED_APP_CHANNEL;

  const handleUpdateChannelChange = useCallback(
    (channel: DesktopUpdateChannel) => {
      const bridge = window.desktopBridge;
      if (
        !bridge ||
        typeof bridge.setUpdateChannel !== "function" ||
        channel === selectedUpdateChannel
      ) {
        return;
      }

      setIsChangingUpdateChannel(true);
      void bridge
        .setUpdateChannel(channel)
        .catch((error: unknown) => {
          toastManager.add(
            stackedThreadToast({
              type: "error",
              title: "Could not change update track",
              description: "Sparky couldn't change the update track. Try again later.",
            }),
          );
        })
        .finally(() => {
          setIsChangingUpdateChannel(false);
        });
    },
    [selectedUpdateChannel],
  );

  const handleButtonClick = useCallback(() => {
    const bridge = window.desktopBridge;
    if (!bridge) return;

    const action = updateState ? resolveDesktopUpdateButtonAction(updateState) : "none";

    if (action === "download") {
      void bridge.downloadUpdate().catch((error: unknown) => {
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: "Could not download update",
            description: "Sparky couldn't download this update. Try again in a moment.",
          }),
        );
      });
      return;
    }

    if (action === "install") {
      const confirmed = window.confirm(
        getDesktopUpdateInstallConfirmationMessage(
          updateState ?? { availableVersion: null, downloadedVersion: null },
        ),
      );
      if (!confirmed) return;
      void bridge.installUpdate().catch((error: unknown) => {
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: "Could not install update",
            description: "Sparky couldn't install this update. Try again later.",
          }),
        );
      });
      return;
    }

    if (typeof bridge.checkForUpdate !== "function") return;
    void bridge
      .checkForUpdate()
      .then((result) => {
        if (!result.checked) {
          toastManager.add(
            stackedThreadToast({
              type: "error",
              title: "Could not check for updates",
              description: "Sparky couldn't check for an update right now. Try again later.",
            }),
          );
        }
      })
      .catch((error: unknown) => {
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: "Could not check for updates",
            description: "Sparky couldn't check for an update right now. Try again later.",
          }),
        );
      });
  }, [updateState]);

  const action = updateState ? resolveDesktopUpdateButtonAction(updateState) : "none";
  const buttonTooltip = updateState ? getDesktopUpdateButtonTooltip(updateState) : null;
  const buttonDisabled =
    action === "none"
      ? !canCheckForUpdate(updateState)
      : isDesktopUpdateButtonDisabled(updateState);

  const actionLabel: Record<string, string> = { download: "Download", install: "Install" };
  const statusLabel: Record<string, string> = {
    checking: "Checking…",
    downloading: "Downloading…",
    "up-to-date": "Up to Date",
  };
  const buttonLabel =
    actionLabel[action] ?? statusLabel[updateState?.status ?? ""] ?? "Check for Updates";
  const description =
    action === "download" || action === "install"
      ? "Update available."
      : "Current version of the application.";

  return (
    <>
      <SettingsRow
        title={<AboutVersionTitle />}
        description={description}
        control={
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  size="xs"
                  variant={action === "install" ? "default" : "outline"}
                  disabled={buttonDisabled}
                  onClick={handleButtonClick}
                >
                  {buttonLabel}
                </Button>
              }
            />
            {buttonTooltip ? <TooltipPopup>{buttonTooltip}</TooltipPopup> : null}
          </Tooltip>
        }
      />
      {hasDesktopBridge ? (
        <SettingsRow
          title="Update track"
          description="Stable follows full releases. Beta follows automated nightly builds."
          control={
            <Select
              value={selectedUpdateChannel}
              onValueChange={(value) => {
                handleUpdateChannelChange(value as DesktopUpdateChannel);
              }}
            >
              <SelectTrigger
                className="w-full sm:w-40"
                aria-label="Update track"
                disabled={isChangingUpdateChannel}
              >
                <SelectValue>{selectedUpdateChannel === "nightly" ? "Beta" : "Stable"}</SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                <SelectItem hideIndicator value="latest">
                  Stable
                </SelectItem>
                <SelectItem hideIndicator value="nightly">
                  Beta
                </SelectItem>
              </SelectPopup>
            </Select>
          }
        />
      ) : selectedHostedAppChannel ? (
        <SettingsRow
          title="Update track"
          description="Switches the hosted app release channel."
          control={
            <Select
              value={selectedHostedAppChannel}
              onValueChange={(value) => {
                if (value === selectedHostedAppChannel) return;
                window.location.assign(
                  buildHostedChannelSelectionUrl({ channel: value as HostedAppChannel }),
                );
              }}
            >
              <SelectTrigger className="w-full sm:w-40" aria-label="Update track">
                <SelectValue>{HOSTED_APP_CHANNEL_LABEL}</SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                <SelectItem hideIndicator value="latest">
                  Latest
                </SelectItem>
                <SelectItem hideIndicator value="nightly">
                  Nightly
                </SelectItem>
              </SelectPopup>
            </Select>
          }
        />
      ) : null}
    </>
  );
}

export function useSettingsRestore(onRestored?: () => void) {
  const { theme, setTheme } = useTheme();
  const settings = usePrimarySettings();
  const updateSettings = useUpdatePrimarySettings();

  const isGitWritingModelDirty = !Equal.equals(
    settings.textGenerationModelSelection ?? null,
    DEFAULT_UNIFIED_SETTINGS.textGenerationModelSelection ?? null,
  );

  const changedSettingLabels = useMemo(
    () => [
      ...(theme !== "system" ? ["Theme"] : []),
      ...(settings.timestampFormat !== DEFAULT_UNIFIED_SETTINGS.timestampFormat
        ? ["Time format"]
        : []),
      ...(settings.sidebarThreadPreviewCount !== DEFAULT_UNIFIED_SETTINGS.sidebarThreadPreviewCount
        ? ["Visible threads"]
        : []),
      ...(settings.wordWrap !== DEFAULT_UNIFIED_SETTINGS.wordWrap ? ["Word wrap"] : []),
      ...(settings.persistentBrowserProfileEnabled !==
      DEFAULT_UNIFIED_SETTINGS.persistentBrowserProfileEnabled
        ? ["Persistent browser profile"]
        : []),
      ...(settings.diffIgnoreWhitespace !== DEFAULT_UNIFIED_SETTINGS.diffIgnoreWhitespace
        ? ["Diff whitespace changes"]
        : []),
      ...(settings.enableAssistantStreaming !== DEFAULT_UNIFIED_SETTINGS.enableAssistantStreaming
        ? ["Assistant output"]
        : []),
      ...(settings.streamingTextAnimation !== DEFAULT_UNIFIED_SETTINGS.streamingTextAnimation
        ? ["Streaming text animation"]
        : []),
      ...(Duration.toMillis(settings.automaticGitFetchInterval) !==
      Duration.toMillis(DEFAULT_UNIFIED_SETTINGS.automaticGitFetchInterval)
        ? ["Automatic Git fetch interval"]
        : []),
      ...(settings.addProjectBaseDirectory !== DEFAULT_UNIFIED_SETTINGS.addProjectBaseDirectory
        ? ["Add project base directory"]
        : []),

      ...(isGitWritingModelDirty ? ["Git writing model"] : []),
    ],
    [
      isGitWritingModelDirty,
      settings.addProjectBaseDirectory,
      settings.diffIgnoreWhitespace,
      settings.automaticGitFetchInterval,
      settings.enableAssistantStreaming,
      settings.streamingTextAnimation,
      settings.sidebarThreadPreviewCount,
      settings.timestampFormat,
      settings.wordWrap,
      settings.persistentBrowserProfileEnabled,
      theme,
    ],
  );

  const restoreDefaults = useCallback(async () => {
    if (changedSettingLabels.length === 0) return;
    const api = readLocalApi();
    const confirmed = await (api ?? ensureLocalApi()).dialogs.confirm(
      ["Restore default settings?", `This will reset: ${changedSettingLabels.join(", ")}.`].join(
        "\n",
      ),
    );
    if (!confirmed) return;

    setTheme("system");
    updateSettings({
      timestampFormat: DEFAULT_UNIFIED_SETTINGS.timestampFormat,
      wordWrap: DEFAULT_UNIFIED_SETTINGS.wordWrap,
      persistentBrowserProfileEnabled: DEFAULT_UNIFIED_SETTINGS.persistentBrowserProfileEnabled,
      diffIgnoreWhitespace: DEFAULT_UNIFIED_SETTINGS.diffIgnoreWhitespace,
      sidebarThreadPreviewCount: DEFAULT_UNIFIED_SETTINGS.sidebarThreadPreviewCount,
      enableAssistantStreaming: DEFAULT_UNIFIED_SETTINGS.enableAssistantStreaming,
      streamingTextAnimation: DEFAULT_UNIFIED_SETTINGS.streamingTextAnimation,
      automaticGitFetchInterval: DEFAULT_UNIFIED_SETTINGS.automaticGitFetchInterval,
      addProjectBaseDirectory: DEFAULT_UNIFIED_SETTINGS.addProjectBaseDirectory,
      textGenerationModelSelection: DEFAULT_UNIFIED_SETTINGS.textGenerationModelSelection,
    });
    onRestored?.();
  }, [changedSettingLabels, onRestored, setTheme, updateSettings]);

  return {
    changedSettingLabels,
    restoreDefaults,
  };
}

export function GeneralSettingsPanel() {
  const { theme, setTheme } = useTheme();
  const settings = usePrimarySettings();
  const updateSettings = useUpdatePrimarySettings();
  const persistentBrowserProfileEnabled = useClientSettings(
    (clientSettings) => clientSettings.persistentBrowserProfileEnabled,
  );
  const sidebarThreadsGroupedByProject = useClientSettings(
    (clientSettings) => clientSettings.sidebarThreadsGroupedByProject,
  );
  const sidebarLayout = useClientSettings((clientSettings) => clientSettings.sidebarLayout);
  const autoScrollThreads = useClientSettings((clientSettings) => clientSettings.autoScrollThreads);
  const notifyOnAgentAttention = useClientSettings(
    (clientSettings) => clientSettings.notifyOnAgentAttention,
  );
  // Writes persist the whole settings snapshot, so a toggle made before the
  // saved settings load could overwrite them with defaults.
  const clientSettingsHydrated = useClientSettingsHydrated();
  const updateClientSettings = useUpdateClientSettings();
  const observability = useAtomValue(primaryServerObservabilityAtom);
  const serverProviders = useAtomValue(primaryServerProvidersAtom);
  const diagnosticsDescription = formatDiagnosticsDescription({
    localTracingEnabled: observability?.localTracingEnabled ?? false,
    otlpTracesEnabled: observability?.otlpTracesEnabled ?? false,
    otlpTracesUrl: observability?.otlpTracesUrl,
    otlpMetricsEnabled: observability?.otlpMetricsEnabled ?? false,
    otlpMetricsUrl: observability?.otlpMetricsUrl,
  });

  const textGenerationModelSelection = resolveAppModelSelectionState(settings, serverProviders);
  const textGenInstanceId = textGenerationModelSelection.instanceId;
  const textGenModel = textGenerationModelSelection.model;
  const textGenModelOptions = textGenerationModelSelection.options;
  const gitModelInstanceEntries = sortProviderInstanceEntries(
    applyProviderInstanceSettings(deriveProviderInstanceEntries(serverProviders), settings),
  );
  const textGenInstanceEntry = gitModelInstanceEntries.find(
    (entry) => entry.instanceId === textGenInstanceId,
  );
  const textGenProvider: ProviderDriverKind =
    textGenInstanceEntry?.driverKind ?? DEFAULT_DRIVER_KIND;
  const gitModelOptionsByInstance = getCustomModelOptionsByInstance(
    settings,
    serverProviders,
    textGenInstanceId,
    textGenModel,
  );
  const isGitWritingModelDirty = !Equal.equals(
    settings.textGenerationModelSelection ?? null,
    DEFAULT_UNIFIED_SETTINGS.textGenerationModelSelection ?? null,
  );
  const pullRequestReviewModelSelection = resolveAppModelSelectionState(
    {
      ...settings,
      textGenerationModelSelection:
        settings.pullRequestReviewModelSelection ?? settings.textGenerationModelSelection,
    },
    serverProviders,
  );
  const pullRequestReviewModelOptions = getCustomModelOptionsByInstance(
    settings,
    serverProviders,
    pullRequestReviewModelSelection.instanceId,
    pullRequestReviewModelSelection.model,
  );
  const isPullRequestReviewModelDirty = settings.pullRequestReviewModelSelection !== null;
  const isPullRequestReviewFocusDirty =
    settings.pullRequestReviewFocus !== DEFAULT_UNIFIED_SETTINGS.pullRequestReviewFocus;
  const isPullRequestReviewEffortDirty =
    settings.pullRequestReviewEffort !== DEFAULT_UNIFIED_SETTINGS.pullRequestReviewEffort;

  return (
    <SettingsPageContainer>
      <SettingsSection title="General">
        <SettingsRow
          title="Theme"
          description="Choose how Sparky looks across the app."
          resetAction={
            theme !== "system" ? (
              <SettingResetButton label="theme" onClick={() => setTheme("system")} />
            ) : null
          }
          control={
            <Select
              value={theme}
              onValueChange={(value) => {
                if (value === "system" || value === "light" || value === "dark") {
                  setTheme(value);
                }
              }}
            >
              <SelectTrigger className="w-full sm:w-40" aria-label="Theme preference">
                <SelectValue>
                  {THEME_OPTIONS.find((option) => option.value === theme)?.label ?? "System"}
                </SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                {THEME_OPTIONS.map((option) => (
                  <SelectItem hideIndicator key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />

        <SettingsRow
          title="Group threads by project"
          description="Organize the thread list under project folders instead of listing threads together by recent activity."
          control={
            <Switch
              checked={sidebarThreadsGroupedByProject}
              onCheckedChange={(checked) =>
                updateClientSettings({ sidebarThreadsGroupedByProject: Boolean(checked) })
              }
              aria-label="Group threads by project"
            />
          }
        />

        <SettingsRow
          title="Auto-scroll threads"
          description="Keep the conversation at the latest message as new content arrives."
          control={
            <Switch
              checked={autoScrollThreads}
              onCheckedChange={(checked) =>
                updateClientSettings({ autoScrollThreads: Boolean(checked) })
              }
              aria-label="Auto-scroll threads"
            />
          }
        />

        <SettingsRow
          title="Notify when an agent needs approval or input"
          description="Show a desktop notification when a background thread stops and waits for your approval to run a tool or answer a question."
          control={
            <Switch
              checked={notifyOnAgentAttention}
              disabled={!clientSettingsHydrated}
              onCheckedChange={(checked) =>
                updateClientSettings({ notifyOnAgentAttention: Boolean(checked) })
              }
              aria-label="Notify when an agent needs approval or input"
            />
          }
        />

        <SettingsRow
          title="Sidebar layout"
          description="Full lists every action with labels at the top. Focused keeps New chat at the top and moves the other actions to icons beside Settings."
          control={
            <Select
              value={sidebarLayout}
              onValueChange={(value) => {
                if (value === "vertical" || value === "horizontal") {
                  updateClientSettings({ sidebarLayout: value });
                }
              }}
            >
              <SelectTrigger className="w-full sm:w-40" aria-label="Sidebar layout">
                <SelectValue>
                  {SIDEBAR_LAYOUT_OPTIONS.find((option) => option.value === sidebarLayout)?.label ??
                    "Full"}
                </SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                {SIDEBAR_LAYOUT_OPTIONS.map((option) => (
                  <SelectItem hideIndicator key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />

        {typeof window !== "undefined" && window.desktopBridge?.preview ? (
          <SettingsRow
            title="Persistent browser profile"
            description="Keep website sign-ins across Sparky restarts and share them across browser tabs. Turn off for temporary sessions."
            control={
              <Switch
                checked={persistentBrowserProfileEnabled}
                onCheckedChange={(checked) =>
                  updateClientSettings({ persistentBrowserProfileEnabled: Boolean(checked) })
                }
                aria-label="Persistent browser profile"
              />
            }
          />
        ) : null}

        <SettingsRow
          title="Time format"
          description="System default follows your browser or OS clock preference."
          resetAction={
            settings.timestampFormat !== DEFAULT_UNIFIED_SETTINGS.timestampFormat ? (
              <SettingResetButton
                label="time format"
                onClick={() =>
                  updateSettings({
                    timestampFormat: DEFAULT_UNIFIED_SETTINGS.timestampFormat,
                  })
                }
              />
            ) : null
          }
          control={
            <Select
              value={settings.timestampFormat}
              onValueChange={(value) => {
                if (value === "locale" || value === "12-hour" || value === "24-hour") {
                  updateSettings({ timestampFormat: value });
                }
              }}
            >
              <SelectTrigger className="w-full sm:w-40" aria-label="Timestamp format">
                <SelectValue>{TIMESTAMP_FORMAT_LABELS[settings.timestampFormat]}</SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                <SelectItem hideIndicator value="locale">
                  {TIMESTAMP_FORMAT_LABELS.locale}
                </SelectItem>
                <SelectItem hideIndicator value="12-hour">
                  {TIMESTAMP_FORMAT_LABELS["12-hour"]}
                </SelectItem>
                <SelectItem hideIndicator value="24-hour">
                  {TIMESTAMP_FORMAT_LABELS["24-hour"]}
                </SelectItem>
              </SelectPopup>
            </Select>
          }
        />

        <SettingsRow
          title="Word wrap"
          description="Wrap long lines in code blocks, tables, diffs, and file previews by default."
          resetAction={
            settings.wordWrap !== DEFAULT_UNIFIED_SETTINGS.wordWrap ? (
              <SettingResetButton
                label="word wrapping"
                onClick={() =>
                  updateSettings({
                    wordWrap: DEFAULT_UNIFIED_SETTINGS.wordWrap,
                  })
                }
              />
            ) : null
          }
          control={
            <Switch
              checked={settings.wordWrap}
              onCheckedChange={(checked) => updateSettings({ wordWrap: Boolean(checked) })}
              aria-label="Wrap code, tables, diffs, and file previews by default"
            />
          }
        />

        <SettingsRow
          title="Hide whitespace changes"
          description="Set whether the diff panel ignores whitespace-only edits by default."
          resetAction={
            settings.diffIgnoreWhitespace !== DEFAULT_UNIFIED_SETTINGS.diffIgnoreWhitespace ? (
              <SettingResetButton
                label="diff whitespace changes"
                onClick={() =>
                  updateSettings({
                    diffIgnoreWhitespace: DEFAULT_UNIFIED_SETTINGS.diffIgnoreWhitespace,
                  })
                }
              />
            ) : null
          }
          control={
            <Switch
              checked={settings.diffIgnoreWhitespace}
              onCheckedChange={(checked) =>
                updateSettings({ diffIgnoreWhitespace: Boolean(checked) })
              }
              aria-label="Hide whitespace changes by default"
            />
          }
        />

        <SettingsRow
          title="Assistant output"
          description="Show token-by-token output while a response is in progress."
          resetAction={
            settings.enableAssistantStreaming !==
            DEFAULT_UNIFIED_SETTINGS.enableAssistantStreaming ? (
              <SettingResetButton
                label="assistant output"
                onClick={() =>
                  updateSettings({
                    enableAssistantStreaming: DEFAULT_UNIFIED_SETTINGS.enableAssistantStreaming,
                  })
                }
              />
            ) : null
          }
          control={
            <Switch
              checked={settings.enableAssistantStreaming}
              onCheckedChange={(checked) =>
                updateSettings({ enableAssistantStreaming: Boolean(checked) })
              }
              aria-label="Stream assistant messages"
            />
          }
        />

        <SettingsRow
          title="Prewarm Sparky process"
          description="Keep one idle Sparky process ready so new threads can start faster."
          resetAction={
            settings.sparkyProcessPrewarming !==
            DEFAULT_UNIFIED_SETTINGS.sparkyProcessPrewarming ? (
              <SettingResetButton
                label="Sparky process prewarming"
                onClick={() =>
                  updateSettings({
                    sparkyProcessPrewarming: DEFAULT_UNIFIED_SETTINGS.sparkyProcessPrewarming,
                  })
                }
              />
            ) : null
          }
          control={
            <Switch
              checked={settings.sparkyProcessPrewarming}
              onCheckedChange={(checked) =>
                updateSettings({ sparkyProcessPrewarming: Boolean(checked) })
              }
              aria-label="Prewarm Sparky process"
            />
          }
        />

        <SettingsRow
          title="Streaming text animation"
          description="Choose how newly streamed words appear while existing text stays stable."
          resetAction={
            settings.streamingTextAnimation !== DEFAULT_UNIFIED_SETTINGS.streamingTextAnimation ? (
              <SettingResetButton
                label="streaming text animation"
                onClick={() =>
                  updateSettings({
                    streamingTextAnimation: DEFAULT_UNIFIED_SETTINGS.streamingTextAnimation,
                  })
                }
              />
            ) : null
          }
          control={
            <Select
              value={settings.streamingTextAnimation}
              onValueChange={(value) => {
                if (value === "lift" || value === "words") {
                  updateSettings({ streamingTextAnimation: value });
                }
              }}
            >
              <SelectTrigger className="w-full sm:w-44" aria-label="Streaming text animation">
                <SelectValue>
                  {STREAMING_TEXT_ANIMATION_OPTIONS.find(
                    (option) => option.value === settings.streamingTextAnimation,
                  )?.label ?? "Fade + lift"}
                </SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                {STREAMING_TEXT_ANIMATION_OPTIONS.map((option) => (
                  <SelectItem hideIndicator key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />

        <SettingsRow
          title="Add project starts in"
          description='Leave empty to use "~/" when the Add Project browser opens.'
          resetAction={
            settings.addProjectBaseDirectory !==
            DEFAULT_UNIFIED_SETTINGS.addProjectBaseDirectory ? (
              <SettingResetButton
                label="add project base directory"
                onClick={() =>
                  updateSettings({
                    addProjectBaseDirectory: DEFAULT_UNIFIED_SETTINGS.addProjectBaseDirectory,
                  })
                }
              />
            ) : null
          }
          control={
            <DraftInput
              className="w-full sm:w-72"
              value={settings.addProjectBaseDirectory}
              onCommit={(next) => updateSettings({ addProjectBaseDirectory: next })}
              placeholder="~/"
              spellCheck={false}
              aria-label="Add project base directory"
            />
          }
        />

        <SettingsRow
          title="Text generation model"
          description="Configure the model used for generated commit messages, PR titles, and similar Git text."
          resetAction={
            isGitWritingModelDirty ? (
              <SettingResetButton
                label="text generation model"
                onClick={() =>
                  updateSettings({
                    textGenerationModelSelection:
                      DEFAULT_UNIFIED_SETTINGS.textGenerationModelSelection,
                  })
                }
              />
            ) : null
          }
          control={
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              <ProviderModelPicker
                activeInstanceId={textGenInstanceId}
                model={textGenModel}
                lockedProvider={null}
                instanceEntries={gitModelInstanceEntries}
                modelOptionsByInstance={gitModelOptionsByInstance}
                triggerVariant="outline"
                triggerClassName="min-w-0 max-w-none shrink-0 text-foreground/90 hover:text-foreground"
                onInstanceModelChange={(instanceId, model) => {
                  updateSettings({
                    textGenerationModelSelection: resolveAppModelSelectionState(
                      {
                        ...settings,
                        textGenerationModelSelection: createModelSelection(instanceId, model),
                      },
                      serverProviders,
                    ),
                  });
                }}
              />
              <TraitsPicker
                provider={textGenProvider}
                models={
                  // Use the exact instance's models (rather than the
                  // first-kind-match) so a custom text-gen instance like
                  // `codex_personal` gets its own model list, not the
                  // default Codex one.
                  textGenInstanceEntry?.models ?? []
                }
                model={textGenModel}
                prompt=""
                onPromptChange={() => {}}
                modelOptions={textGenModelOptions}
                allowPromptInjectedEffort={false}
                triggerVariant="outline"
                triggerClassName="min-w-0 max-w-none shrink-0 text-foreground/90 hover:text-foreground"
                onModelOptionsChange={(nextOptions) => {
                  updateSettings({
                    textGenerationModelSelection: resolveAppModelSelectionState(
                      {
                        ...settings,
                        textGenerationModelSelection: createModelSelection(
                          textGenInstanceId,
                          textGenModel,
                          nextOptions,
                        ),
                      },
                      serverProviders,
                    ),
                  });
                }}
              />
            </div>
          }
        />
      </SettingsSection>

      <SettingsSection title="Pull request reviews">
        <SettingsRow
          title="Review model"
          description="Choose the model for background pull request reviews. Defaults to the text generation model."
          resetAction={
            isPullRequestReviewModelDirty ? (
              <SettingResetButton
                label="pull request review model"
                onClick={() => updateSettings({ pullRequestReviewModelSelection: null })}
              />
            ) : null
          }
          control={
            <ProviderModelPicker
              activeInstanceId={pullRequestReviewModelSelection.instanceId}
              model={pullRequestReviewModelSelection.model}
              lockedProvider={null}
              instanceEntries={gitModelInstanceEntries}
              modelOptionsByInstance={pullRequestReviewModelOptions}
              triggerVariant="outline"
              triggerClassName="min-w-0 max-w-none shrink-0 text-foreground/90 hover:text-foreground"
              onInstanceModelChange={(instanceId, model) => {
                updateSettings({
                  pullRequestReviewModelSelection: resolveAppModelSelectionState(
                    {
                      ...settings,
                      textGenerationModelSelection: createModelSelection(instanceId, model),
                    },
                    serverProviders,
                  ),
                });
              }}
            />
          }
        />

        <SettingsRow
          title="Review focus"
          description="Limit findings to security, all actionable bugs, critical issues, or simple bugs."
          resetAction={
            isPullRequestReviewFocusDirty ? (
              <SettingResetButton
                label="pull request review focus"
                onClick={() =>
                  updateSettings({
                    pullRequestReviewFocus: DEFAULT_UNIFIED_SETTINGS.pullRequestReviewFocus,
                  })
                }
              />
            ) : null
          }
          control={
            <Select
              value={settings.pullRequestReviewFocus}
              onValueChange={(value) => {
                if (
                  value === "security" ||
                  value === "all" ||
                  value === "critical" ||
                  value === "simple"
                ) {
                  updateSettings({ pullRequestReviewFocus: value });
                }
              }}
            >
              <SelectTrigger className="w-full sm:w-48" aria-label="Pull request review focus">
                <SelectValue />
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                <SelectItem hideIndicator value="security">
                  Security only
                </SelectItem>
                <SelectItem hideIndicator value="all">
                  All actionable bugs
                </SelectItem>
                <SelectItem hideIndicator value="critical">
                  Critical issues
                </SelectItem>
                <SelectItem hideIndicator value="simple">
                  Simple bugs
                </SelectItem>
              </SelectPopup>
            </Select>
          }
        />

        <SettingsRow
          title="Review effort"
          description="Quick prioritizes high-confidence issues; deep examines edge cases and regressions."
          resetAction={
            isPullRequestReviewEffortDirty ? (
              <SettingResetButton
                label="pull request review effort"
                onClick={() =>
                  updateSettings({
                    pullRequestReviewEffort: DEFAULT_UNIFIED_SETTINGS.pullRequestReviewEffort,
                  })
                }
              />
            ) : null
          }
          control={
            <Select
              value={settings.pullRequestReviewEffort}
              onValueChange={(value) => {
                if (value === "quick" || value === "thorough" || value === "deep") {
                  updateSettings({ pullRequestReviewEffort: value });
                }
              }}
            >
              <SelectTrigger className="w-full sm:w-48" aria-label="Pull request review effort">
                <SelectValue />
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                <SelectItem hideIndicator value="quick">
                  Quick
                </SelectItem>
                <SelectItem hideIndicator value="thorough">
                  Thorough
                </SelectItem>
                <SelectItem hideIndicator value="deep">
                  Deep
                </SelectItem>
              </SelectPopup>
            </Select>
          }
        />
      </SettingsSection>

      <ConnectionRecoverySection />

      <SettingsSection title="About">
        {isElectron || HOSTED_APP_CHANNEL ? (
          <AboutVersionSection />
        ) : (
          <SettingsRow
            title={<AboutVersionTitle />}
            description="Current version of the application."
          />
        )}
        <SettingsRow
          title="Diagnostics"
          description={diagnosticsDescription}
          control={
            <Button render={<Link to="/settings/diagnostics" />} size="xs" variant="outline">
              View diagnostics
            </Button>
          }
        />
      </SettingsSection>
    </SettingsPageContainer>
  );
}
