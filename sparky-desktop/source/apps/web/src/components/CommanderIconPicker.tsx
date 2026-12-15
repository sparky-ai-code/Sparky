import type { CommanderIcon as CommanderIconValue } from "@sparky/contracts";
import { useEffect, useRef, useState } from "react";

import { useCommanderActions } from "../hooks/useCommanderActions";
import { COMMANDER_MASCOT_ICONS } from "../lib/commanderMascots";
import { resizeImageToIconDataUrl } from "../lib/commanderSidebar";
import { requestCommanderIcon, useCommanderIconRequest } from "./commanderIconRequest";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "./ui/dialog";

const DEFAULT_COMMANDER_ICON = {
  kind: "image",
  dataUrl: COMMANDER_MASCOT_ICONS[0].dataUrl,
} satisfies CommanderIconValue;
const ACCEPTED_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];

export function CommanderIconPicker(props: {
  readonly threadId: string | null;
  readonly mode: "promote" | "change";
  readonly onClose: () => void;
}) {
  const { threadId, mode, onClose } = props;
  const commanders = useCommanderActions();
  const [selected, setSelected] = useState<CommanderIconValue>(DEFAULT_COMMANDER_ICON);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Start each open with the current icon (change) or the default (promote).
  useEffect(() => {
    if (threadId === null) return;
    setError(null);
    const current = commanders.commanders.find((commander) => commander.threadId === threadId);
    setSelected(current?.icon ?? DEFAULT_COMMANDER_ICON);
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

  const selectedMascotId =
    selected.kind === "image"
      ? COMMANDER_MASCOT_ICONS.find((mascot) => mascot.dataUrl === selected.dataUrl)?.id
      : undefined;

  return (
    <Dialog open={threadId !== null} onOpenChange={(open) => (open ? undefined : close())}>
      <DialogPopup className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{mode === "promote" ? "Make Commander" : "Change icon"}</DialogTitle>
          <DialogDescription>Choose a mascot, or upload your own image.</DialogDescription>
        </DialogHeader>
        <DialogPanel scrollFade={false} className="flex flex-col gap-3">
          <div role="group" aria-label="Sparky mascots" className="grid grid-cols-4 gap-2">
            {COMMANDER_MASCOT_ICONS.map(({ id, label, dataUrl }) => {
              const active = selectedMascotId === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-label={`${label} mascot`}
                  aria-pressed={active}
                  disabled={busy}
                  onClick={() => setSelected({ kind: "image", dataUrl })}
                  className={`flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg border p-1.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 ${
                    active
                      ? "border-ring/50 bg-accent text-accent-foreground"
                      : "border-transparent text-muted-foreground hover:border-border hover:bg-accent hover:text-accent-foreground"
                  }`}
                >
                  <img src={dataUrl} alt="" className="size-9 object-contain" />
                  <span className="max-w-full truncate text-[0.6875rem] leading-4">{label}</span>
                </button>
              );
            })}
          </div>
          {selected.kind === "lucide" ? (
            <p className="text-muted-foreground text-xs">
              Your current icon stays until you choose a mascot or upload an image.
            </p>
          ) : null}
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
            >
              Upload image
            </Button>
            {selected.kind === "image" && !selectedMascotId ? (
              <img
                src={selected.dataUrl}
                alt="Selected icon"
                className="size-8 rounded-md object-cover ring-1 ring-border"
              />
            ) : null}
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPTED_IMAGE_TYPES.join(",")}
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(event) => {
                void uploadImage(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
          </div>
          {error ? (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          ) : null}
        </DialogPanel>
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
