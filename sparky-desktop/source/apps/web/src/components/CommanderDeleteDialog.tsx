import { useState } from "react";

import { useCommanderActions } from "../hooks/useCommanderActions";
import { requestCommanderDelete, useCommanderDeleteTarget } from "./commanderDeleteRequest";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPopup,
  DialogTitle,
} from "./ui/dialog";

/**
 * Deleting a Commander removes its triggers and schedule. The three data choices
 * below are separate. Each one defaults to keeping the data, so nothing is lost
 * unless the user ticks it.
 */
export function CommanderDeleteDialog(props: {
  readonly threadId: string | null;
  readonly onClose: () => void;
}) {
  const { threadId, onClose } = props;
  const commanders = useCommanderActions();
  const [deleteMemory, setDeleteMemory] = useState(false);
  const [deleteActivityLog, setDeleteActivityLog] = useState(false);
  const [deleteBackgroundThreads, setDeleteBackgroundThreads] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    if (busy) return;
    setError(null);
    setDeleteMemory(false);
    setDeleteActivityLog(false);
    setDeleteBackgroundThreads(false);
    onClose();
  };

  const confirm = async () => {
    if (threadId === null) return;
    setBusy(true);
    setError(null);
    try {
      const result = await commanders.remove({
        threadId,
        deleteMemory,
        deleteActivityLog,
        deleteBackgroundThreads,
      });
      if (result._tag === "Failure") {
        setError("The Commander could not be deleted. Nothing was removed.");
        return;
      }
      commanders.refresh();
      setBusy(false);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The Commander could not be deleted.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={threadId !== null} onOpenChange={(open) => (open ? undefined : close())}>
      <DialogPopup className="max-w-md">
        <DialogHeader>
          <DialogTitle>Delete Commander</DialogTitle>
          <DialogDescription>
            This removes the Commander's triggers and scheduled memory runs. Choose what else to
            delete. Each choice is separate, and the default keeps the data.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3 px-6 pb-2 text-sm">
          <label className="flex items-start gap-2">
            <Checkbox
              checked={deleteMemory}
              onCheckedChange={(checked) => setDeleteMemory(checked === true)}
            />
            <span>Delete the memory file (Sparky-Commander.md)</span>
          </label>
          <label className="flex items-start gap-2">
            <Checkbox
              checked={deleteActivityLog}
              onCheckedChange={(checked) => setDeleteActivityLog(checked === true)}
            />
            <span>Delete the activity log</span>
          </label>
          <label className="flex items-start gap-2">
            <Checkbox
              checked={deleteBackgroundThreads}
              onCheckedChange={(checked) => setDeleteBackgroundThreads(checked === true)}
            />
            <span>Delete the background threads it started</span>
          </label>
          {error ? (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={() => void confirm()} disabled={busy}>
            {busy ? "Deleting…" : "Delete Commander"}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

/** Mount once. Opens whenever a menu requests a Commander delete. */
export function CommanderDeleteHost() {
  const threadId = useCommanderDeleteTarget();
  return <CommanderDeleteDialog threadId={threadId} onClose={() => requestCommanderDelete(null)} />;
}
