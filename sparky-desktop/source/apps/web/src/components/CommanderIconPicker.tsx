import {
  COMMANDER_LUCIDE_ICON_NAMES,
  type CommanderIcon as CommanderIconValue,
  type CommanderLucideIconName,
} from "@sparky/contracts";
import { useEffect, useRef, useState } from "react";

import { useCommanderActions } from "../hooks/useCommanderActions";
import { COMMANDER_MASCOT_ICONS } from "../lib/commanderMascots";
import { COMMANDER_ICON_COMPONENTS, resizeImageToIconDataUrl } from "../lib/commanderSidebar";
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
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  const tileClass = (active: boolean) =>
    `flex size-9 items-center justify-center rounded-md outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring ${
      active
        ? "bg-accent text-foreground ring-1 ring-border"
        : "text-muted-foreground hover:bg-accent hover:text-foreground"
    }`;

  return (
    <Dialog open={threadId !== null} onOpenChange={(open) => (open ? undefined : close())}>
      <DialogPopup className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{mode === "promote" ? "Make Commander" : "Change icon"}</DialogTitle>
          <DialogDescription>Choose an icon, or upload your own.</DialogDescription>
        </DialogHeader>
        <DialogPanel scrollFade={false} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <p id="commander-mascot-label" className="text-muted-foreground text-xs font-medium">
              Sparky mascots
            </p>
            <div
              role="group"
              aria-labelledby="commander-mascot-label"
              className="grid grid-cols-6 gap-1"
            >
              {COMMANDER_MASCOT_ICONS.map(({ id, label, dataUrl }) => {
                const active = selected.kind === "image" && selected.dataUrl === dataUrl;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-label={`${label} mascot`}
                    title={label}
                    aria-pressed={active}
                    onClick={() => setSelected({ kind: "image", dataUrl })}
                    className={tileClass(active)}
                  >
                    <img src={dataUrl} alt="" className="size-7 object-contain" />
                  </button>
                );
              })}
            </div>
          </div>
          <div role="group" aria-label="Icons" className="grid grid-cols-6 gap-1">
            {COMMANDER_LUCIDE_ICON_NAMES.map((name) => {
              const Glyph = COMMANDER_ICON_COMPONENTS[name];
              return (
                <button
                  key={name}
                  type="button"
                  aria-label={name}
                  aria-pressed={isSelected(name)}
                  onClick={() => setSelected({ kind: "lucide", name })}
                  className={tileClass(isSelected(name))}
                >
                  <Glyph className="size-4" aria-hidden="true" />
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
            >
              Upload image
            </Button>
            {selected.kind === "image" ? (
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
