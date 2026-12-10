import { useEffect, useMemo, useRef, useState } from "react";
import {
  PROJECT_ICON_GLYPH_NAMES,
  type ClientSettings,
  type ProjectIcon,
  type UiDesign,
} from "@sparky/contracts";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@sparky/client-runtime/state/runtime";
import { ArchiveIcon, ArchiveRestoreIcon, CopyIcon, PencilIcon, Trash2Icon } from "lucide-react";

import {
  useClientSettings,
  useLatestClientSettings,
  usePrimarySettings,
  useUpdateClientSettings,
  useUpdatePrimarySettings,
} from "../../hooks/useSettings";
import { resizeImageToIconDataUrl } from "../../lib/commanderSidebar";
import { randomUUID } from "../../lib/utils";
import { useProjects } from "../../state/entities";
import { projectEnvironment } from "../../state/projects";
import { useAtomCommand } from "../../state/use-atom-command";
import { PROJECT_GLYPH_COMPONENTS, ProjectBadge } from "../ProjectBadge";
import { PROJECT_ICON_GLYPH_LABELS, normalizeProjectLetters } from "../projectIconHelpers";
import { Button } from "../ui/button";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";
import {
  designJsStatus,
  designOfLiveContent,
  partitionDesigns,
  type DesignJsStatus,
} from "./customizationLibrary";

const JS_STATUS_LABEL: Record<DesignJsStatus, string> = {
  none: "CSS only",
  approved: "JavaScript on",
  "needs-approval": "JavaScript waiting for approval",
};

const NAME_INPUT_CLASS =
  "h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-ring";

function formatUpdated(updatedAt: number): string {
  if (!updatedAt) return "Saved before dates were recorded";
  return `Updated ${new Date(updatedAt).toLocaleString()}`;
}

function SaveCurrentDesign(props: { readonly onSave: (name: string) => void }) {
  const [name, setName] = useState("");
  const trimmed = name.trim();
  return (
    <form
      className="flex min-w-0 flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:px-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!trimmed) return;
        props.onSave(trimmed);
        setName("");
      }}
    >
      <input
        aria-label="Name for the current design"
        placeholder="Name this design"
        value={name}
        onChange={(event) => setName(event.currentTarget.value)}
        className={NAME_INPUT_CLASS}
      />
      <Button type="submit" size="sm" disabled={!trimmed} className="sm:shrink-0">
        Save to library
      </Button>
    </form>
  );
}

function DesignRow(props: {
  readonly design: UiDesign;
  readonly isCurrent: boolean;
  readonly onUse: () => void;
  readonly onArchive: () => void;
  readonly onUnarchive: () => void;
  readonly onDelete: () => void;
  readonly onRename: (name: string) => void;
  readonly onDuplicate: () => void;
}) {
  const { design, isCurrent } = props;
  const status = designJsStatus(design);
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState(design.name);
  const trimmedDraft = draftName.trim();

  const startRename = () => {
    setDraftName(design.name);
    setRenaming(true);
  };
  const finishRename = () => {
    if (trimmedDraft && trimmedDraft !== design.name) props.onRename(trimmedDraft);
    setRenaming(false);
  };

  return (
    <div className="min-w-0 space-y-2 border-t border-border px-4 py-3 first:border-t-0 sm:px-5">
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1 space-y-1">
          {renaming ? (
            <form
              className="flex min-w-0 flex-wrap items-center gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                finishRename();
              }}
            >
              <input
                aria-label="Design name"
                autoFocus
                value={draftName}
                onChange={(event) => setDraftName(event.currentTarget.value)}
                className={`${NAME_INPUT_CLASS} min-w-40`}
              />
              <Button type="submit" size="sm" disabled={!trimmedDraft}>
                Save name
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => setRenaming(false)}>
                Cancel
              </Button>
            </form>
          ) : (
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="min-w-0 break-words text-sm font-medium text-foreground">
                {design.name}
              </span>
              {isCurrent ? (
                <span className="shrink-0 rounded bg-primary/15 px-1.5 py-0.5 text-xs text-primary">
                  In use
                </span>
              ) : null}
            </div>
          )}
          <p className="break-words text-xs text-muted-foreground">
            {JS_STATUS_LABEL[status]} · {formatUpdated(design.updatedAt)}
          </p>
        </div>
        <div className="flex min-w-0 flex-wrap gap-2 sm:shrink-0 sm:justify-end">
          {isCurrent ? null : (
            <Button variant="outline" size="sm" onClick={props.onUse}>
              Use this design
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={startRename} disabled={renaming}>
            <PencilIcon className="size-3.5" />
            Rename
          </Button>
          <Button variant="outline" size="sm" onClick={props.onDuplicate}>
            <CopyIcon className="size-3.5" />
            Duplicate
          </Button>
          {design.archived ? (
            <Button variant="outline" size="sm" onClick={props.onUnarchive}>
              <ArchiveRestoreIcon className="size-3.5" />
              Restore
            </Button>
          ) : (
            <Button variant="outline" size="sm" onClick={props.onArchive}>
              <ArchiveIcon className="size-3.5" />
              Archive
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={props.onDelete}>
            <Trash2Icon className="size-3.5" />
            Delete
          </Button>
        </div>
      </div>
      <details className="min-w-0 text-xs">
        <summary className="cursor-pointer text-muted-foreground">Show code</summary>
        <pre className="mt-2 max-h-48 max-w-full overflow-auto rounded-md border border-border bg-muted/40 p-3 whitespace-pre-wrap break-words">
          {design.css || "/* no CSS */"}
          {design.js ? `\n\n// JavaScript\n${design.js}` : ""}
        </pre>
      </details>
    </div>
  );
}

const ACCEPTED_PROJECT_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
const selectProjectIcons = (settings: ClientSettings) => settings.projectIcons;

type ProjectEntry = ReturnType<typeof useProjects>[number];

function projectIconTileClass(active: boolean): string {
  return `flex size-8 items-center justify-center rounded-md outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring ${
    active
      ? "bg-accent text-foreground ring-1 ring-border"
      : "text-muted-foreground hover:bg-accent hover:text-foreground"
  }`;
}

function ProjectRow(props: {
  readonly project: ProjectEntry;
  readonly icon: ProjectIcon | undefined;
  readonly onRename: (title: string) => Promise<boolean>;
  readonly onIconChange: (icon: ProjectIcon | undefined) => void;
}) {
  const { project, icon } = props;
  const [draftName, setDraftName] = useState(project.title);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [iconError, setIconError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Bumped on every icon selection; a pending image upload applies only if it is still the latest.
  const iconSelectionRef = useRef(0);
  const trimmedName = draftName.trim();

  // Show the project's current name when it changes elsewhere, such as in the sidebar. Only a draft
  // that still matches the previous title follows the change, so text typed after a save is kept.
  const syncedTitleRef = useRef(project.title);
  useEffect(() => {
    const previousTitle = syncedTitleRef.current;
    syncedTitleRef.current = project.title;
    setDraftName((current) => (current === previousTitle ? project.title : current));
  }, [project.title]);

  const saveName = () => {
    if (!trimmedName || trimmedName === project.title) {
      setDraftName(project.title);
      return;
    }
    void props.onRename(trimmedName).then((saved) => {
      // Restore the original title only if the draft still holds the rejected value.
      if (!saved) setDraftName((current) => (current === trimmedName ? project.title : current));
    });
  };

  // Invalidate any pending upload when the row unmounts, so a late decode cannot write after remount.
  useEffect(
    () => () => {
      iconSelectionRef.current += 1;
    },
    [],
  );

  const selectIcon = (icon: ProjectIcon | undefined) => {
    iconSelectionRef.current += 1;
    setIconError(null);
    props.onIconChange(icon);
  };

  const uploadImage = async (file: File | undefined) => {
    if (!file) return;
    const selection = ++iconSelectionRef.current;
    setIconError(null);
    if (!ACCEPTED_PROJECT_IMAGE_TYPES.includes(file.type)) {
      setIconError("Choose a PNG, JPEG, or WebP image.");
      return;
    }
    try {
      const dataUrl = await resizeImageToIconDataUrl(file);
      if (selection !== iconSelectionRef.current) return;
      props.onIconChange({ kind: "image", dataUrl });
      setIconError(null);
    } catch (cause) {
      if (selection !== iconSelectionRef.current) return;
      setIconError(cause instanceof Error ? cause.message : "That image could not be read.");
    }
  };

  return (
    <div className="min-w-0 space-y-2 border-t border-border px-4 py-3 first:border-t-0 sm:px-5">
      <div className="flex min-w-0 items-center gap-3">
        <ProjectBadge name={project.title} icon={icon} />
        <form
          className="min-w-0 flex-1"
          onSubmit={(event) => {
            event.preventDefault();
            saveName();
          }}
        >
          <input
            aria-label={`Name for ${project.title}`}
            value={draftName}
            onChange={(event) => setDraftName(event.currentTarget.value)}
            onBlur={saveName}
            className={NAME_INPUT_CLASS}
          />
        </form>
        <Button
          variant="outline"
          size="sm"
          aria-expanded={pickerOpen}
          onClick={() => setPickerOpen((open) => !open)}
          className="shrink-0"
        >
          {pickerOpen ? "Done" : "Change icon"}
        </Button>
      </div>
      {pickerOpen ? (
        <div className="space-y-2 pl-8">
          <div role="group" aria-label="Icons" className="flex flex-wrap gap-1">
            {PROJECT_ICON_GLYPH_NAMES.map((name) => {
              const Glyph = PROJECT_GLYPH_COMPONENTS[name];
              const active = icon?.kind === "glyph" && icon.name === name;
              return (
                <button
                  key={name}
                  type="button"
                  aria-label={PROJECT_ICON_GLYPH_LABELS[name]}
                  aria-pressed={active}
                  onClick={() => selectIcon({ kind: "glyph", name })}
                  className={projectIconTileClass(active)}
                >
                  <Glyph className="size-4" aria-hidden="true" />
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              aria-label="Letters"
              placeholder="Letters"
              value={icon?.kind === "letters" ? icon.text : ""}
              onChange={(event) => {
                const text = normalizeProjectLetters(event.currentTarget.value);
                selectIcon(text ? { kind: "letters", text } : undefined);
              }}
              className={`${NAME_INPUT_CLASS} w-24 flex-none`}
            />
            <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
              Upload image
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPTED_PROJECT_IMAGE_TYPES.join(",")}
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(event) => {
                void uploadImage(event.currentTarget.files?.[0]);
                event.currentTarget.value = "";
              }}
            />
            <Button
              variant="outline"
              size="sm"
              disabled={!icon}
              onClick={() => selectIcon(undefined)}
            >
              Use initial
            </Button>
          </div>
          {iconError ? (
            <p role="alert" className="text-sm text-destructive">
              {iconError}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function ProjectsSection() {
  const projects = useProjects();
  const projectIcons = useClientSettings(selectProjectIcons);
  const getClientSettings = useLatestClientSettings();
  const updateClientSettings = useUpdateClientSettings();
  const renameProject = useAtomCommand(projectEnvironment.update, { reportFailure: false });
  const sortedProjects = useMemo(
    () => [...projects].sort((left, right) => left.title.localeCompare(right.title)),
    [projects],
  );

  // Read the latest icons, not the render-time `projectIcons`: an image upload for one
  // project finishes after an await, and a stale record would drop another project's change.
  const setProjectIcon = (projectId: string, icon: ProjectIcon | undefined) => {
    const next = { ...getClientSettings().projectIcons };
    if (icon) next[projectId] = icon;
    else delete next[projectId];
    updateClientSettings({ projectIcons: next });
  };

  const rename = async (project: ProjectEntry, title: string): Promise<boolean> => {
    const result = await renameProject({
      environmentId: project.environmentId,
      input: { projectId: project.id, title },
    });
    if (result._tag === "Success") return true;
    if (!isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: "Failed to rename project",
          description: error instanceof Error ? error.message : "An error occurred.",
        }),
      );
    }
    return false;
  };

  return (
    <SettingsSection title="Projects" className="space-y-2">
      {sortedProjects.length === 0 ? (
        <p className="px-4 py-3 text-sm text-muted-foreground sm:px-5">
          No projects yet. Each project you add appears here, where you can name it and choose an
          icon. Its threads show that icon.
        </p>
      ) : (
        sortedProjects.map((project) => (
          <ProjectRow
            key={`${project.environmentId}:${project.id}`}
            project={project}
            icon={projectIcons[project.id]}
            onRename={(title) => rename(project, title)}
            onIconChange={(icon) => setProjectIcon(project.id, icon)}
          />
        ))
      )}
    </SettingsSection>
  );
}

export function CustomizationSettingsPanel() {
  const ui = usePrimarySettings((settings) => settings.uiCustomization);
  const updateSettings = useUpdatePrimarySettings();
  const [showArchived, setShowArchived] = useState(false);

  const { active, archived } = partitionDesigns(ui.designs);
  const current = designOfLiveContent(ui);
  const hasCustomUi = ui.css.length > 0 || ui.js.length > 0;
  const hasPrevious = ui.previousCss !== ui.css || ui.previousJs !== ui.js;
  const jsAwaitingApproval = ui.js.trim().length > 0 && !ui.jsApproved;
  const canSaveCurrent = hasCustomUi && current === undefined;

  const sendDesignAction = (
    type: "activate" | "archive" | "unarchive" | "delete",
    design: UiDesign,
  ) => {
    if (type === "delete") {
      const warning =
        current?.id === design.id
          ? `Delete "${design.name}"? It is the design in use, so Sparky's look will reset.`
          : `Delete "${design.name}" from your library?`;
      if (!window.confirm(warning)) return;
    }
    void updateSettings({ uiCustomization: { designAction: { type, id: design.id } } });
  };

  const renameDesign = (design: UiDesign, name: string) => {
    void updateSettings({ uiCustomization: { designRename: { id: design.id, name } } });
  };

  const duplicateDesign = (design: UiDesign) => {
    void updateSettings({
      uiCustomization: {
        designDuplicate: { sourceId: design.id, id: randomUUID(), name: `${design.name} copy` },
      },
    });
  };

  const saveCurrentDesign = (name: string) => {
    void updateSettings({ uiCustomization: { designCreate: { id: randomUUID(), name } } });
  };

  const renderDesignRow = (design: UiDesign) => (
    <DesignRow
      key={design.id}
      design={design}
      isCurrent={current?.id === design.id}
      onUse={() => sendDesignAction("activate", design)}
      onArchive={() => sendDesignAction("archive", design)}
      onUnarchive={() => sendDesignAction("unarchive", design)}
      onDelete={() => sendDesignAction("delete", design)}
      onRename={(name) => renameDesign(design, name)}
      onDuplicate={() => duplicateDesign(design)}
    />
  );

  return (
    <SettingsPageContainer>
      <ProjectsSection />
      <SettingsSection title="Current design" className="space-y-2">
        <SettingsRow
          title={current ? current.name : hasCustomUi ? "Unsaved customization" : "Default look"}
          description={
            hasCustomUi
              ? `Revision ${ui.revision}. If a design hides Settings, press Ctrl+Alt+Shift+U to turn safe mode on or off.`
              : "Sparky uses its default look. Ask Sparky in chat to design one; each design is saved below."
          }
          className="py-2.5"
          control={
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={!hasPrevious}
                onClick={() => void updateSettings({ uiCustomization: { action: "undo" } })}
              >
                Undo last change
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={!hasCustomUi}
                onClick={() => void updateSettings({ uiCustomization: { action: "remove" } })}
              >
                Stop using custom design
              </Button>
            </div>
          }
        />
        {jsAwaitingApproval ? (
          <SettingsRow
            title="The JavaScript in this design is waiting for your approval"
            description="It does not run until you review it. It runs with the same access as Sparky itself, so only approve code you trust."
            className="py-2.5"
            control={
              <Button
                size="sm"
                onClick={() =>
                  void updateSettings({ uiCustomization: { approveRevision: ui.revision } })
                }
              >
                Approve and run
              </Button>
            }
          />
        ) : null}
      </SettingsSection>

      <SettingsSection title="Library" className="space-y-2">
        {canSaveCurrent ? <SaveCurrentDesign onSave={saveCurrentDesign} /> : null}
        {active.length === 0 ? (
          <p className="px-4 py-3 text-sm text-muted-foreground sm:px-5">
            No designs yet. Each change Sparky makes to its look is saved here, so you can switch
            back to any of them.
          </p>
        ) : (
          active.map(renderDesignRow)
        )}
      </SettingsSection>

      {archived.length > 0 ? (
        <SettingsSection title="Archived" className="space-y-2">
          <SettingsRow
            title={`${archived.length} archived ${archived.length === 1 ? "design" : "designs"}`}
            description="Archived designs are hidden from the library until you restore them."
            className="py-2.5"
            control={
              <Button variant="outline" size="sm" onClick={() => setShowArchived((open) => !open)}>
                {showArchived ? "Hide archived" : "Show archived"}
              </Button>
            }
          />
          {showArchived ? archived.map(renderDesignRow) : null}
        </SettingsSection>
      ) : null}
    </SettingsPageContainer>
  );
}
