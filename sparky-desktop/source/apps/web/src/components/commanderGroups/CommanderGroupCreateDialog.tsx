import type { CommanderGroupRecord, CommanderIcon as CommanderIconValue } from "@sparky/contracts";
import { useEffect, useState } from "react";

import { useCommanderGroups } from "../../hooks/useCommanderGroups";
import { CommanderIcon } from "../CommanderIcon";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "../ui/dialog";
import { Input } from "../ui/input";
import { checkCreateGroupDraft, toggleSelectedId } from "./commanderGroupForm";

export interface CommanderChoice {
  readonly threadId: string;
  readonly title: string;
  readonly icon: CommanderIconValue;
}

/** Pop-up to create a group: a name and a checkbox for each Commander. */
export function CommanderGroupCreateDialog(props: {
  readonly open: boolean;
  readonly commanders: readonly CommanderChoice[];
  readonly onOpenChange: (open: boolean) => void;
  readonly onCreated?: (group: CommanderGroupRecord) => void;
}) {
  const { open, commanders, onOpenChange, onCreated } = props;
  const groups = useCommanderGroups();
  const [name, setName] = useState("");
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Each open starts blank, so a previous group's picks never carry over.
  useEffect(() => {
    if (!open) return;
    setName("");
    setSelected(new Set());
    setError(null);
  }, [open]);

  const close = () => {
    if (busy) return;
    onOpenChange(false);
  };

  const confirm = async () => {
    const check = checkCreateGroupDraft({ name, commanderIds: [...selected] });
    if (!check.ok) {
      setError(check.error);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await groups.create(check.input);
      if (result._tag !== "Success") {
        setError("The group could not be created. Nothing changed.");
        return;
      }
      groups.refresh();
      onCreated?.(result.value);
      onOpenChange(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The group could not be created.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : close())}>
      <DialogPopup className="max-w-sm">
        <DialogHeader>
          <DialogTitle>New group</DialogTitle>
          <DialogDescription>Name the group and pick its Commanders. A Commander can be in several groups.</DialogDescription>
        </DialogHeader>
        <DialogPanel scrollFade={false} className="flex flex-col gap-3">
          <Input
            aria-label="Group name"
            placeholder="Group name"
            value={name}
            disabled={busy}
            onChange={(event) => setName(event.target.value)}
          />
          {commanders.length === 0 ? (
            <p className="text-sm text-muted-foreground">Make a Commander first, then group it here.</p>
          ) : (
            <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto" aria-label="Commanders">
              {commanders.map((commander) => {
                const checked = selected.has(commander.threadId);
                return (
                  <li key={commander.threadId}>
                    <label className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent">
                      <Checkbox
                        aria-label={commander.title}
                        checked={checked}
                        disabled={busy}
                        onCheckedChange={() => setSelected((prev) => toggleSelectedId(prev, commander.threadId))}
                      />
                      <CommanderIcon icon={commander.icon} className="size-3.5 text-muted-foreground" />
                      <span className="flex-1 truncate">{commander.title}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button disabled={busy} onClick={() => void confirm()}>
            Create group
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
