import { memo, useState } from "react";
import type { ThreadGroup } from "@sparky/contracts";
import { findThreadGroupId } from "@sparky/shared/threadGroups";

import { CheckIcon } from "../Hugeicons";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { useThreadGroups } from "./useThreadGroups";
import { useThreadMoveDialogStore } from "./threadMoveDialogStore";

// Pseudo-options in the folder list. Folder ids are UUIDs, so these never collide.
const NO_FOLDER_OPTION = "__no_folder__";
const NEW_FOLDER_OPTION = "__new_folder__";

// Opened from a thread row's "Move to folder" item. Rendered once at the sidebar
// root; the form inside remounts for each thread, so its state starts fresh.
export const ThreadMoveToFolderDialog = memo(function ThreadMoveToFolderDialog() {
  const target = useThreadMoveDialogStore((state) => state.target);
  const close = useThreadMoveDialogStore((state) => state.close);
  const threadGroups = useThreadGroups();
  const currentGroupId = target
    ? findThreadGroupId(threadGroups.threadGroups, target.threadId)
    : null;

  return (
    <Dialog
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogPopup className="max-w-md">
        <MoveToFolderForm
          key={target?.threadId ?? "closed"}
          threadId={target?.threadId ?? ""}
          threadTitle={target?.title ?? ""}
          groups={threadGroups.threadGroups}
          currentGroupId={currentGroupId}
          onCreateAndMove={threadGroups.createGroupAndMoveThread}
          onMove={threadGroups.moveThreadIntoGroup}
          onRemove={threadGroups.removeThreadFromGroup}
          onDone={close}
        />
      </DialogPopup>
    </Dialog>
  );
});

interface MoveToFolderFormProps {
  readonly threadId: string;
  readonly threadTitle: string;
  readonly groups: readonly ThreadGroup[];
  readonly currentGroupId: string | null;
  readonly onCreateAndMove: (name: string, threadId: string) => boolean;
  readonly onMove: (threadId: string, groupId: string) => boolean;
  readonly onRemove: (threadId: string) => void;
  readonly onDone: () => void;
}

const MoveToFolderForm = memo(function MoveToFolderForm(props: MoveToFolderFormProps) {
  const { threadId, threadTitle, groups, currentGroupId, onCreateAndMove, onMove, onRemove, onDone } =
    props;
  const [selection, setSelection] = useState<string | null>(currentGroupId);
  const [newFolderName, setNewFolderName] = useState("");

  const trimmedNewFolderName = newFolderName.trim();
  // Each option is "already the case" when selecting it would change nothing.
  const canApply =
    selection !== null &&
    selection !== currentGroupId &&
    !(selection === NO_FOLDER_OPTION && currentGroupId === null) &&
    !(selection === NEW_FOLDER_OPTION && trimmedNewFolderName.length === 0);

  const apply = () => {
    if (!canApply || selection === null) return;
    if (selection === NO_FOLDER_OPTION) {
      onRemove(threadId);
      onDone();
      return;
    }
    if (selection === NEW_FOLDER_OPTION) {
      if (onCreateAndMove(trimmedNewFolderName, threadId)) onDone();
      return;
    }
    if (onMove(threadId, selection)) onDone();
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Move to folder</DialogTitle>
        <DialogDescription>
          {threadTitle ? `Choose a folder for "${threadTitle}".` : "Choose a folder."}
        </DialogDescription>
      </DialogHeader>
      <DialogPanel className="space-y-2">
        <div role="radiogroup" aria-label="Folders" className="flex flex-col gap-1">
          {currentGroupId !== null ? (
            <FolderOption
              label="Remove from folder"
              testId="move-to-folder-remove"
              selected={selection === NO_FOLDER_OPTION}
              onSelect={() => setSelection(NO_FOLDER_OPTION)}
            />
          ) : null}
          {groups.map((group) => (
            <FolderOption
              key={group.id}
              label={group.name}
              count={group.threadIds.length}
              testId={`move-to-folder-option-${group.id}`}
              selected={selection === group.id}
              onSelect={() => setSelection(group.id)}
            />
          ))}
          <FolderOption
            label="New folder"
            testId="move-to-folder-new"
            selected={selection === NEW_FOLDER_OPTION}
            onSelect={() => setSelection(NEW_FOLDER_OPTION)}
          />
        </div>
        {selection === NEW_FOLDER_OPTION ? (
          <Input
            aria-label="New folder name"
            placeholder="Folder name"
            autoFocus
            value={newFolderName}
            onChange={(event) => setNewFolderName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                apply();
              }
            }}
          />
        ) : null}
      </DialogPanel>
      <DialogFooter>
        <Button variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button disabled={!canApply} onClick={apply}>
          Move
        </Button>
      </DialogFooter>
    </>
  );
});

function FolderOption(props: {
  readonly label: string;
  readonly count?: number;
  readonly testId: string;
  readonly selected: boolean;
  readonly onSelect: () => void;
}) {
  const { label, count, testId, selected, onSelect } = props;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      data-testid={testId}
      onClick={onSelect}
      className={`flex h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-sm outline-none transition-colors focus-visible:ring-1 focus-visible:ring-ring ${
        selected ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground"
      }`}
    >
      <span className="flex size-3.5 shrink-0 items-center justify-center">
        {selected ? <CheckIcon className="size-3.5" aria-hidden="true" /> : null}
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count !== undefined ? (
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground/60">{count}</span>
      ) : null}
    </button>
  );
}
