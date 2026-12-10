import {
  type ClientSettings,
  type EnvironmentId,
  type EditorId,
  type OrchestrationThreadActivity,
  type ProjectScript,
  type ResolvedKeybindingsConfig,
  type ThreadId,
} from "@sparky/contracts";
import { scopeThreadRef } from "@sparky/client-runtime/environment";
import { memo } from "react";
import { useNavigate } from "@tanstack/react-router";
import GitActionsControl from "../GitActionsControl";
import { type DraftId } from "~/composerDraftStore";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import ProjectScriptsControl, {
  type NewProjectScriptInput,
  type ProjectScriptActionResult,
} from "../ProjectScriptsControl";
import { ProjectBadge } from "../ProjectBadge";
import { OpenInPicker } from "./OpenInPicker";
import { ThreadUsageChip } from "./ThreadUsageChip";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { useClientSettings } from "../../hooks/useSettings";
import { cn } from "~/lib/utils";
import { EllipsisIcon } from "../Hugeicons";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";

interface ChatHeaderProps {
  activeThreadEnvironmentId: EnvironmentId | undefined;
  activeThreadId: ThreadId;
  draftId?: DraftId;
  activeThreadTitle: string;
  activeProjectId: string | undefined;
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

export const ChatHeader = memo(function ChatHeader({
  activeThreadEnvironmentId,
  activeThreadId,
  draftId,
  activeThreadTitle,
  activeProjectId,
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
  return (
    <div className="@container/header-actions flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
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
                className="min-w-0 flex-1 truncate text-sm font-medium text-foreground"
              >
                {activeThreadTitle}
              </h2>
            }
          />
          <TooltipPopup side="top">{activeThreadTitle}</TooltipPopup>
        </Tooltip>
      </div>
      <div
        data-chat-header-actions
        className={cn(
          "flex shrink-0 items-center justify-end gap-2 @3xl/header-actions:gap-3",
          rightPanelOpen ? "pr-0" : "pr-16",
        )}
      >
        <ThreadUsageChip activities={activeThreadActivities} model={activeThreadModel} />
        {activeProjectScripts && activeThreadEnvironmentId && (
          <ProjectScriptsControl
            scripts={activeProjectScripts}
            keybindings={keybindings}
            preferredScriptId={preferredScriptId}
            onRunScript={onRunProjectScript}
            onAddScript={onAddProjectScript}
            onUpdateScript={onUpdateProjectScript}
            onDeleteScript={onDeleteProjectScript}
          />
        )}
        {showOpenInPicker && activeThreadEnvironmentId && (
          <OpenInPicker
            environmentId={activeThreadEnvironmentId}
            keybindings={keybindings}
            availableEditors={availableEditors}
            openInCwd={openInCwd}
          />
        )}
        {onContinueInNewThread && (
          <Menu>
            <MenuTrigger
              render={<Button aria-label="Thread actions" size="icon-xs" variant="outline" />}
            >
              <EllipsisIcon aria-hidden="true" className="size-4" />
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuItem onClick={onContinueInNewThread}>Continue in new thread</MenuItem>
            </MenuPopup>
          </Menu>
        )}
        {activeProjectName && activeThreadEnvironmentId && (
          <GitActionsControl
            gitCwd={gitCwd}
            activeThreadRef={scopeThreadRef(activeThreadEnvironmentId, activeThreadId)}
            {...(draftId ? { draftId } : {})}
          />
        )}
        {activeProjectName ? (
          <Menu>
            <MenuTrigger
              render={
                <button
                  type="button"
                  aria-label="Thread and project actions"
                  data-testid="chat-header-more"
                  className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                />
              }
            >
              <EllipsisIcon className="size-4" aria-hidden="true" />
            </MenuTrigger>
            <MenuPopup align="end" side="bottom">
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
            </MenuPopup>
          </Menu>
        ) : null}
      </div>
    </div>
  );
});
