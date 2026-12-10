import {
  type EnvironmentId,
  type EditorId,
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
import { readLocalApi } from "~/localApi";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import ProjectScriptsControl, {
  type NewProjectScriptInput,
  type ProjectScriptActionResult,
} from "../ProjectScriptsControl";
import { OpenInPicker } from "./OpenInPicker";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { cn } from "~/lib/utils";

interface ChatHeaderProps {
  /** Workspace-scoped environment; undefined disables Git, editor and script actions. */
  activeThreadEnvironmentId: EnvironmentId | undefined;
  /** The thread's own environment. Always set, so export works for project-free chats too. */
  threadEnvironmentId: EnvironmentId;
  activeThreadId: ThreadId;
  draftId?: DraftId;
  activeThreadTitle: string;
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

const THREAD_EXPORT_COPY_ID = "copy-markdown";
const THREAD_EXPORT_SAVE_ID = "save-markdown";

/** Ellipsis button that opens the thread's Markdown export actions. */
function ThreadExportMenuButton({ threadRef }: { threadRef: ScopedThreadRef }) {
  const handleClick = async (event: React.MouseEvent<HTMLButtonElement>) => {
    const api = readLocalApi();
    if (!api) return;
    const clicked = await api.contextMenu.show(
      [
        { id: THREAD_EXPORT_COPY_ID, label: "Copy thread as Markdown" },
        { id: THREAD_EXPORT_SAVE_ID, label: "Save as .md…" },
      ],
      { x: event.clientX, y: event.clientY },
    );
    if (clicked === THREAD_EXPORT_COPY_ID) {
      void copyThreadMarkdown(threadRef);
    } else if (clicked === THREAD_EXPORT_SAVE_ID) {
      void saveThreadMarkdown(threadRef);
    }
  };

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            aria-label="Thread actions"
            onClick={handleClick}
            size="icon-xs"
            type="button"
            variant="ghost"
            className="text-muted-foreground hover:text-foreground"
          />
        }
      >
        <EllipsisIcon className="size-4" />
      </TooltipTrigger>
      <TooltipPopup>
        <p>Thread actions</p>
      </TooltipPopup>
    </Tooltip>
  );
}

export const ChatHeader = memo(function ChatHeader({
  activeThreadEnvironmentId,
  threadEnvironmentId,
  activeThreadId,
  draftId,
  activeThreadTitle,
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
        {activeProjectName && activeThreadEnvironmentId && (
          <GitActionsControl
            gitCwd={gitCwd}
            activeThreadRef={scopeThreadRef(activeThreadEnvironmentId, activeThreadId)}
            {...(draftId ? { draftId } : {})}
          />
        )}
        <ThreadExportMenuButton threadRef={scopeThreadRef(threadEnvironmentId, activeThreadId)} />
      </div>
    </div>
  );
});
