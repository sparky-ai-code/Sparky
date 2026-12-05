import { COMMANDER_LUCIDE_ICON_NAMES, type CommanderIcon as CommanderIconValue, type CommanderLucideIconName } from "@sparky/contracts";
import { useEffect, useState } from "react";

import { useCommanderActions } from "../hooks/useCommanderActions";
import { COMMANDER_ICON_COMPONENTS, resizeImageToIconDataUrl } from "../lib/commanderSidebar";
import { requestCommanderIcon, useCommanderIconRequest } from "./commanderIconRequest";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPopup,
  DialogTitle,
} from "./ui/dialog";

/** The default icon is selected when the picker opens. */
export const DEFAULT_COMMANDER_ICON: CommanderLucideIconName = "bot";
const ACCEPTED_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];

export function CommanderIconPicker(props: {
  readonly threadId: string | null;
  readonly mode: "promote" | "change";
  readonly onClose: () => void;
}) {
  const { threadId, mode, onClose } = props;
  const commanders = useCommanderActions();
  const [selected, setSelected] = useState<CommanderIconValue>({
    kind: "lucide",
    name: DEFAULT_COMMANDER_ICON,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Start each open with the current icon (change) or the default (promote).
  useEffect(() => {
    if (threadId === null) return;
    setError(null);
    const current = commanders.commanders.find((commander) => commander.threadId === threadId);
    setSelected(current?.icon ?? { kind: "lucide", name: DEFAULT_COMMANDER_ICON });
    // Re-seed only when the picker opens for a different thread.
  }, [threadId]);

  const close = () => {
    if (busy) return;
    setError(null);
    onClose();
  };

  const uploadImage = async (file: File | undefined) => {
    if (!file) return;
    if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
      setError("Choose a PNG, JPEG, or WebP image.");
      return;
    }
    try {
      const dataUrl = await resizeImageToIconDataUrl(file);
      setSelected({ kind: "image", dataUrl });
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That image could not be read.");
    }
  };

  const confirm = async () => {
    if (threadId === null) return;
    setBusy(true);
    setError(null);
    try {
      const result =
        mode === "promote"
          ? await commanders.promote({ threadId, actor: "user", icon: selected })
          : await commanders.setIcon(threadId, selected);
      if (result._tag === "Failure") {
        setError("The icon could not be saved. Nothing changed.");
        return;
      }
      commanders.refresh();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The icon could not be saved.");
    } finally {
      setBusy(false);
    }
  };

  const isSelected = (name: CommanderLucideIconName) =>
    selected.kind === "lucide" && selected.name === name;

  return (
    <Dialog open={threadId !== null} onOpenChange={(open) => (open ? undefined : close())}>
      <DialogPopup className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{mode === "promote" ? "Make a Commander" : "Change icon"}</DialogTitle>
          <DialogDescription>
            Pick a built-in icon, or upload an image. Uploads are resized to a small square.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4 px-6 pb-2">
          <div role="group" aria-label="Built-in icons" className="grid grid-cols-6 gap-2">
            {COMMANDER_LUCIDE_ICON_NAMES.map((name) => {
              const Glyph = COMMANDER_ICON_COMPONENTS[name];
              return (
                <button
                  key={name}
                  type="button"
                  aria-label={name}
                  aria-pressed={isSelected(name)}
                  onClick={() => setSelected({ kind: "lucide", name })}
                  className={`flex items-center justify-center rounded-md border p-2 ${
                    isSelected(name) ? "border-primary bg-accent" : "border-border"
                  }`}
                >
                  <Glyph className="size-4" aria-hidden="true" />
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-3 text-sm">
            <label className="inline-flex cursor-pointer items-center gap-2">
              <span className="rounded-md border border-border px-3 py-1.5 hover:bg-accent">
                Upload image
              </span>
              <input
                type="file"
                accept={ACCEPTED_IMAGE_TYPES.join(",")}
                className="sr-only"
                onChange={(event) => void uploadImage(event.target.files?.[0])}
              />
            </label>
            {selected.kind === "image" ? (
              <img
                src={selected.dataUrl}
                alt="Uploaded icon preview"
                className="size-8 rounded-sm object-cover"
              />
            ) : null}
          </div>
          {error ? (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void confirm()} disabled={busy}>
            {busy ? "Saving…" : mode === "promote" ? "Make Commander" : "Save icon"}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

/** Mount once. Opens whenever a menu asks for an icon. */
export function CommanderIconPickerHost() {
  const request = useCommanderIconRequest();
  return (
    <CommanderIconPicker
      threadId={request?.threadId ?? null}
      mode={request?.mode ?? "promote"}
      onClose={() => requestCommanderIcon(null)}
    />
  );
}
