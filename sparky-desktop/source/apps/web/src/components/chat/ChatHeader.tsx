import {
  type ClientSettings,
  type EnvironmentId,
  type EditorId,
  type OrchestrationThreadActivity,
  type ProjectScript,
  type ResolvedKeybindingsConfig,
  type ThreadId,
} from "@sparky/contracts";
import { scopedThreadKey, scopeThreadRef } from "@sparky/client-runtime/environment";
import { useNavigate } from "@tanstack/react-router";
import { Fragment, memo } from "react";
import { useGitActionsControl } from "../GitActionsControl";
import { EllipsisIcon } from "../Hugeicons";
import { type DraftId } from "~/composerDraftStore";
import { copyThreadMarkdown, saveThreadMarkdown } from "~/threadMarkdownActions";
import { Button } from "../ui/button";
import { Group } from "../ui/group";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import {
  type NewProjectScriptInput,
  type ProjectScriptActionResult,
  useProjectScriptsControl,
} from "../ProjectScriptsControl";
import { ProjectBadge } from "../ProjectBadge";
import { useOpenInPicker } from "./OpenInPicker";
import { ChatHeaderThreadTabs } from "./ThreadTabs";
import { ThreadHeartbeatChip } from "./ThreadHeartbeatChip";
import { ThreadUsageChip } from "./ThreadUsageChip";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { useClientSettings } from "../../hooks/useSettings";
import { cn } from "~/lib/utils";

interface ChatHeaderProps {
  /** Workspace-scoped environment; undefined disables Git, editor and script actions. */
  activeThreadEnvironmentId: EnvironmentId | undefined;
  /** The thread's own environment. Always set, so export works for project-free chats too. */
  threadEnvironmentId: EnvironmentId;
  activeThreadId: ThreadId;
  draftId?: DraftId;
  activeThreadTitle: string;
  activeProjectId: string | undefined;
  /** True while a sent message has not reached the server yet; blocks Markdown export. */
  hasPendingUserMessage?: boolean;
  activeThreadModel?: string | undefined;
  activeThreadActivities?: ReadonlyArray<OrchestrationThreadActivity> | undefined;
  activeProjectName: string | undefined;
  openInCwd: string | null;
  /** The project root. "Copy project path" copies it, even in a worktree thread. */
  projectRootPath: string | null;
  activeProjectScripts: ReadonlyArray<ProjectScript> | undefined;
  preferredScriptId: string | null;
  keybindings: ResolvedKeybindingsConfig;
  availableEditors: ReadonlyArray<EditorId>;
  rightPanelOpen: boolean;
  gitCwd: string | null;
  onRunProjectScript: (script: ProjectScript) => void;
  onAddProjectScript: (input: NewProjectScriptInput) => Promise<ProjectScriptActionResult>;
  onUpdateProjectScript: (
    scriptId: string,
    input: NewProjectScriptInput,
  ) => Promise<ProjectScriptActionResult>;
  onDeleteProjectScript: (scriptId: string) => Promise<ProjectScriptActionResult>;
  onContinueInNewThread?: () => void;
  onChooseHandoff?: () => void;
}

export function shouldShowOpenInPicker(input: {
  readonly activeProjectName: string | undefined;
  readonly activeThreadEnvironmentId: EnvironmentId | undefined;
  readonly primaryEnvironmentId: EnvironmentId | null;
}): boolean {
  return (
    Boolean(input.activeProjectName) &&
    input.activeThreadEnvironmentId !== undefined &&
    input.primaryEnvironmentId !== null &&
    input.activeThreadEnvironmentId === input.primaryEnvironmentId
  );
}

const selectProjectIcons = (settings: ClientSettings) => settings.projectIcons;

/** Longest header title shown in full; longer titles are cut to this many words. */
export const HEADER_TITLE_MAX_WORDS = 5;

/**
 * Shortens a thread title for the header: titles longer than five whitespace-separated words
 * are cut to their first five words followed by "...". Titles of five words or fewer are
 * returned unchanged. The full title stays available through the header tooltip.
 */
export function formatHeaderThreadTitle(title: string): string {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (words.length <= HEADER_TITLE_MAX_WORDS) {
    return title;
  }
  return `${words.slice(0, HEADER_TITLE_MAX_WORDS).join(" ")}...`;
}

export const ChatHeader = memo(function ChatHeader({
  activeThreadEnvironmentId,
  threadEnvironmentId,
  activeThreadId,
  draftId,
  activeThreadTitle,
  activeProjectId,
  hasPendingUserMessage = false,
  activeThreadModel,
  activeThreadActivities,
  activeProjectName,
  openInCwd,
  projectRootPath,
  activeProjectScripts,
  preferredScriptId,
  keybindings,
  availableEditors,
  rightPanelOpen,
  gitCwd,
  onRunProjectScript,
  onAddProjectScript,
  onUpdateProjectScript,
  onDeleteProjectScript,
  onContinueInNewThread,
  onChooseHandoff,
}: ChatHeaderProps) {
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const navigate = useNavigate();
  const projectIcons = useClientSettings(selectProjectIcons);
  const projectIcon = activeProjectId ? projectIcons[activeProjectId] : undefined;
  const { copyToClipboard: copyProjectPath } = useCopyToClipboard<void>({
    target: "project path",
    onError: (error) => {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: "Failed to copy path",
          description: error instanceof Error ? error.message : "An error occurred.",
        }),
      );
    },
  });
  const showOpenInPicker = shouldShowOpenInPicker({
    activeProjectName,
    activeThreadEnvironmentId,
    primaryEnvironmentId,
  });
  // Script, open-in and git controls need a workspace-scoped environment. Their hooks always
  // run, so fall back to the thread's own environment and gate what is rendered instead.
  const hasWorkspaceEnvironment = activeThreadEnvironmentId !== undefined;
  const scriptsControl = useProjectScriptsControl({
    scripts: hasWorkspaceEnvironment ? activeProjectScripts : undefined,
    scopeKey: hasWorkspaceEnvironment ? (activeProjectId ?? null) : null,
    keybindings,
    preferredScriptId,
    onRunScript: onRunProjectScript,
    onAddScript: onAddProjectScript,
    onUpdateScript: onUpdateProjectScript,
    onDeleteScript: onDeleteProjectScript,
  });
  const openInControl = useOpenInPicker({
    environmentId: activeThreadEnvironmentId ?? threadEnvironmentId,
    keybindings,
    availableEditors,
    openInCwd,
    enableShortcut: showOpenInPicker,
  });
  const gitControl = useGitActionsControl({
    enabled: Boolean(activeProjectName) && hasWorkspaceEnvironment,
    gitCwd,
    activeThreadRef: scopeThreadRef(
      activeThreadEnvironmentId ?? threadEnvironmentId,
      activeThreadId,
    ),
    ...(draftId ? { draftId } : {}),
  });

  const threadRef = scopeThreadRef(threadEnvironmentId, activeThreadId);
  // One "More actions" menu holds every item; groups are separated by dividers.
  const menuGroups = [
    scriptsControl.menuItems,
    showOpenInPicker ? openInControl.menuItems : null,
    gitControl.menuItems,
    activeProjectName ? (
      <>
        <MenuItem onClick={() => void navigate({ to: "/settings/customization" })}>
          Edit project name and icon
        </MenuItem>
        <MenuItem
          disabled={!projectRootPath}
          onClick={() => {
            if (projectRootPath) copyProjectPath(projectRootPath, undefined);
          }}
        >
          Copy project path
        </MenuItem>
      </>
    ) : null,
    <>
      {onContinueInNewThread ? (
        <MenuItem onClick={onContinueInNewThread}>Continue in new thread</MenuItem>
      ) : null}
      {onChooseHandoff ? (
        <MenuItem onClick={onChooseHandoff} disabled={hasPendingUserMessage}>
          Choose handoff context…
        </MenuItem>
      ) : null}
      <MenuItem disabled={hasPendingUserMessage} onClick={() => void copyThreadMarkdown(threadRef)}>
        Copy thread as Markdown
      </MenuItem>
      <MenuItem disabled={hasPendingUserMessage} onClick={() => void saveThreadMarkdown(threadRef)}>
        Save as .md…
      </MenuItem>
    </>,
  ].filter(Boolean);

  return (
    <div className="@container/header-actions flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
      <ChatHeaderThreadTabs
        workspaceTabKey={scopedThreadKey(threadRef)}
        title={activeThreadTitle}
        fallback={
          <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden sm:gap-2">
            {activeProjectName ? (
              <>
                <ProjectBadge name={activeProjectName} icon={projectIcon} />
                <span className="min-w-0 max-w-[40%] shrink truncate text-sm text-muted-foreground">
                  {activeProjectName}
                </span>
                <span aria-hidden="true" className="shrink-0 text-sm text-muted-foreground/50">
                  /
                </span>
              </>
            ) : null}
            <Tooltip>
              <TooltipTrigger
                render={
                  <h2
                    aria-label={activeThreadTitle}
                    className="min-w-0 flex-1 truncate whitespace-nowrap text-sm font-medium text-foreground"
                  >
                    {formatHeaderThreadTitle(activeThreadTitle)}
                  </h2>
                }
              />
              <TooltipPopup side="top">{activeThreadTitle}</TooltipPopup>
            </Tooltip>
          </div>
        }
      />
      <div
        data-chat-header-actions
        className={cn(
          "flex shrink-0 items-center justify-end gap-2 @3xl/header-actions:gap-3",
          rightPanelOpen ? "pr-0" : "pr-16",
        )}
      >
        <ThreadHeartbeatChip environmentId={activeThreadEnvironmentId} threadId={activeThreadId} />
        <ThreadUsageChip activities={activeThreadActivities} model={activeThreadModel} />
        {scriptsControl.primary}
        {showOpenInPicker && openInControl.primary ? (
          <Group aria-label="Open in editor">{openInControl.primary}</Group>
        ) : null}
        {gitControl.primary}
        <Menu
          onOpenChange={(open) => {
            if (open) {
              gitControl.onMenuOpen();
            }
          }}
        >
          <Tooltip>
            <TooltipTrigger
              render={
                <MenuTrigger
                  render={
                    <Button
                      aria-label="More actions"
                      data-testid="chat-header-more"
                      size="icon-xs"
                      type="button"
                      variant="outline"
                    />
                  }
                />
              }
            >
              <EllipsisIcon aria-hidden="true" className="size-4" />
            </TooltipTrigger>
            <TooltipPopup>
              <p>More actions</p>
            </TooltipPopup>
          </Tooltip>
          <MenuPopup align="end" className="min-w-56" side="bottom">
            {menuGroups.map((group, index) => (
              <Fragment key={index}>
                {index > 0 ? <MenuSeparator /> : null}
                {group}
              </Fragment>
            ))}
          </MenuPopup>
        </Menu>
      </div>
    </div>
  );
});
