import { memo, useEffect, useMemo, useRef, useState } from "react";
import { LoaderIcon, StopIcon, VolumeHighIcon } from "../Hugeicons";
import { Button } from "../ui/button";
import { anchoredToastManager } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { isElectron } from "~/env";
import { isSameOriginBrowserPrimary } from "~/environments/primary/httpLayer";
import { markdownToSpeechText } from "~/lib/readAloud/speechText";
import {
  playSpeech,
  primeSpeechPlayback,
  synthesizeSpeech,
} from "~/lib/readAloud/readAloudClient";

const ANCHORED_TOAST_TIMEOUT_MS = 2000;
// The speech model is served by the environment's own server. On a hosted static
// frontend that server is elsewhere, so the control stays hidden there.
const readAloudAvailable = isElectron || isSameOriginBrowserPrimary();

type ReadAloudState = "idle" | "loading" | "playing";

export const MessageReadAloudButton = memo(function MessageReadAloudButton({
  text,
  size = "xs",
  variant = "ghost",
}: {
  text: string;
  size?: "xs" | "icon-xs";
  variant?: "outline" | "ghost";
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [state, setState] = useState<ReadAloudState>("idle");
  const stopRef = useRef<(() => void) | null>(null);
  const unmountedRef = useRef(false);
  const speechText = useMemo(() => markdownToSpeechText(text), [text]);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      stopRef.current?.();
      stopRef.current = null;
    };
  }, []);

  const showError = (message: string) => {
    if (!ref.current) {
      return;
    }
    anchoredToastManager.add({
      data: { tooltipStyle: true },
      positionerProps: { anchor: ref.current },
      timeout: ANCHORED_TOAST_TIMEOUT_MS,
      title: "Couldn't read aloud",
      description: message,
    });
  };

  const onClick = async () => {
    if (state === "playing") {
      stopRef.current?.();
      return;
    }
    if (state === "loading") {
      return;
    }
    if (!speechText) {
      return;
    }

    // Unlock audio inside the click gesture; the synthesis below is async.
    primeSpeechPlayback();
    setState("loading");
    try {
      const wav = await synthesizeSpeech(speechText);
      if (unmountedRef.current) {
        return;
      }
      stopRef.current = playSpeech(
        wav,
        () => {
          stopRef.current = null;
          if (!unmountedRef.current) {
            setState("idle");
          }
        },
        (message) => {
          stopRef.current = null;
          if (!unmountedRef.current) {
            setState("idle");
            showError(message);
          }
        },
      );
      setState("playing");
    } catch (error) {
      if (!unmountedRef.current) {
        setState("idle");
      }
      showError(error instanceof Error ? error.message : "Speech synthesis failed.");
    }
  };

  if (!readAloudAvailable) {
    return null;
  }

  const playing = state === "playing";
  const label = playing ? "Stop reading" : "Read aloud";

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            aria-label={label}
            aria-busy={state === "loading"}
            disabled={!speechText}
            onClick={() => void onClick()}
            ref={ref}
            type="button"
            size={size}
            variant={variant}
            className="text-muted-foreground hover:text-foreground"
          />
        }
      >
        {state === "loading" ? (
          <LoaderIcon className="size-3 animate-spin" />
        ) : playing ? (
          <StopIcon className="size-3" />
        ) : (
          <VolumeHighIcon className="size-3" />
        )}
      </TooltipTrigger>
      <TooltipPopup>
        <p>{label}</p>
      </TooltipPopup>
    </Tooltip>
  );
});
