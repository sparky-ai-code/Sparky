import {
  type EnvironmentId,
  type EditorId,
  type OrchestrationThreadActivity,
  type ProjectScript,
  type ResolvedKeybindingsConfig,
  type ScopedThreadRef,
  type ThreadId,
} from "@sparky/contracts";
import { scopeThreadRef } from "@sparky/client-runtime/environment";
import { memo } from "react";
import GitActionsControl from "../GitActionsControl";
import { EllipsisIcon } from "../Hugeicons";
import { type DraftId } from "~/composerDraftStore";
import { copyThreadMarkdown, saveThreadMarkdown } from "~/threadMarkdownActions";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import ProjectScriptsControl, {
  type NewProjectScriptInput,
  type ProjectScriptActionResult,
} from "../ProjectScriptsControl";
import { OpenInPicker } from "./OpenInPicker";
import { ThreadUsageChip } from "./ThreadUsageChip";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { cn } from "~/lib/utils";
import { EllipsisIcon } from "../Hugeicons";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";

interface ChatHeaderProps {
  /** Workspace-scoped environment; undefined disables Git, editor and script actions. */
  activeThreadEnvironmentId: EnvironmentId | undefined;
  /** The thread's own environment. Always set, so export works for project-free chats too. */
  threadEnvironmentId: EnvironmentId;
  activeThreadId: ThreadId;
  draftId?: DraftId;
  activeThreadTitle: string;
  /** True while a sent message has not reached the server yet; blocks Markdown export. */
  hasPendingUserMessage?: boolean;
  activeThreadModel?: string | undefined;
  activeThreadActivities?: ReadonlyArray<OrchestrationThreadActivity> | undefined;
  activeProjectName: string | undefined;
  openInCwd: string | null;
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


/**
 * Ellipsis menu that opens the thread's Markdown export actions. Built on the shared menu so
 * keyboard users can focus, navigate and activate the items.
 */
function ThreadExportMenuButton({
  threadRef,
  hasPendingUserMessage,
}: {
  threadRef: ScopedThreadRef;
  hasPendingUserMessage: boolean;
}) {
  return (
    <Menu>
      <Tooltip>
        <TooltipTrigger
          render={
            <MenuTrigger
              render={
                <Button
                  aria-label="Thread actions"
                  size="icon-xs"
                  type="button"
                  variant="ghost"
                  className="text-muted-foreground hover:text-foreground"
                />
              }
            />
          }
        >
          <EllipsisIcon className="size-4" />
        </TooltipTrigger>
        <TooltipPopup>
          <p>Thread actions</p>
        </TooltipPopup>
      </Tooltip>
      <MenuPopup align="end">
        <MenuItem
          disabled={hasPendingUserMessage}
          onClick={() => void copyThreadMarkdown(threadRef)}
        >
          Copy thread as Markdown
        </MenuItem>
        <MenuItem
          disabled={hasPendingUserMessage}
          onClick={() => void saveThreadMarkdown(threadRef)}
        >
          Save as .md…
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

export const ChatHeader = memo(function ChatHeader({
  activeThreadEnvironmentId,
  threadEnvironmentId,
  activeThreadId,
  draftId,
  activeThreadTitle,
  hasPendingUserMessage = false,
  activeThreadModel,
  activeThreadActivities,
  activeProjectName,
  openInCwd,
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
  const showOpenInPicker = shouldShowOpenInPicker({
    activeProjectName,
    activeThreadEnvironmentId,
    primaryEnvironmentId,
  });
  return (
    <div className="@container/header-actions flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
      <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden sm:gap-3">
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
        <ThreadExportMenuButton
          threadRef={scopeThreadRef(threadEnvironmentId, activeThreadId)}
          hasPendingUserMessage={hasPendingUserMessage}
        />
      </div>
    </div>
  );
});
