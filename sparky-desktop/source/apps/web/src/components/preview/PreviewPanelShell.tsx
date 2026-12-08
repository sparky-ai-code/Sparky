import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";

import { isElectron } from "~/env";
import { useResizableWidth } from "~/hooks/useResizableWidth";
import { cn } from "~/lib/utils";

import { RightPanelResizeHandle } from "./RightPanelResizeHandle";

export type PreviewPanelMode = "inline" | "sheet" | "sidebar" | "embedded";

const PREVIEW_PANEL_WIDTH_STORAGE_KEY = "t3code:preview-panel-width";
const PREVIEW_PANEL_MIN_WIDTH = 360;
/** Fraction of the viewport allowed, preserving the remaining space for chat. */
const PREVIEW_PANEL_MAX_WIDTH_FRACTION = 0.7;
const PREVIEW_PANEL_DEFAULT_WIDTH = 540;
/** Minimum width kept for the chat column next to an inline panel. */
const PREVIEW_PANEL_CHAT_MIN_WIDTH = 420;

export function getPreviewPanelMaxWidth(viewportWidth: number): number {
  return Math.floor(viewportWidth * PREVIEW_PANEL_MAX_WIDTH_FRACTION);
}

/**
 * Upper bound for an inline panel given the width of the row it shares with
 * the chat column (the row already excludes the thread sidebar). The panel may
 * take at most its fraction of that row and leaves the chat column its
 * minimum width when the row is wide enough. Below roughly 780px the panel's
 * own 360px minimum wins, so chat gets less than the 420px target there.
 */
export function resolvePreviewPanelMaxWidth(rowWidth: number): number {
  const width = Math.floor(rowWidth);
  return Math.max(
    PREVIEW_PANEL_MIN_WIDTH,
    Math.min(getPreviewPanelMaxWidth(width), width - PREVIEW_PANEL_CHAT_MIN_WIDTH),
  );
}

/**
 * Shell for the preview panel. In inline mode the panel is user-resizable
 * via a drag handle on the left edge; width persists per browser. In
 * sheet/sidebar modes the parent owns the size.
 */
export function PreviewPanelShell(props: {
  mode: PreviewPanelMode;
  maximized?: boolean;
  children: ReactNode;
}) {
  const useDragRegion = isElectron && props.mode !== "sheet" && props.mode !== "embedded";
  const isInline = props.mode === "inline";
  const rootRef = useRef<HTMLDivElement>(null);
  const maxWidth = useRowClampedMaxWidth(rootRef);
  const { width, handlers } = useResizableWidth({
    storageKey: PREVIEW_PANEL_WIDTH_STORAGE_KEY,
    defaultWidth: PREVIEW_PANEL_DEFAULT_WIDTH,
    minWidth: PREVIEW_PANEL_MIN_WIDTH,
    maxWidth,
    edge: "left",
  });

  return (
    <div
      ref={rootRef}
      className={cn(
        "relative flex h-full min-h-0 min-w-0 flex-col self-stretch bg-background",
        isInline
          ? props.maximized
            ? "flex-1 border-l border-border"
            : "shrink-0 border-l border-border"
          : "w-full",
      )}
      style={isInline && !props.maximized ? { width: `${width}px` } : undefined}
      data-preview-panel-mode={props.mode}
      data-preview-panel-maximized={props.maximized ? "true" : "false"}
    >
      {isInline && !props.maximized ? <RightPanelResizeHandle handlers={handlers} /> : null}
      {useDragRegion ? <div className="electron-drag-region h-0 w-full" aria-hidden /> : null}
      {props.children}
    </div>
  );
}

/**
 * Track the width of the row the panel sits in (its parent) to derive the
 * upper bound. The row shrinks when the thread sidebar widens or the window
 * narrows, so observing it keeps the clamp correct in both cases; the hook's
 * clamp then re-applies the bound on the next render. The window width is
 * used only until the first measurement.
 */
function useRowClampedMaxWidth(ref: RefObject<HTMLElement | null>): number {
  const [rowWidth, setRowWidth] = useState(() =>
    typeof window === "undefined" ? 1280 : window.innerWidth,
  );
  // Layout effect so the first measurement lands before paint; a passive effect
  // would paint one frame with a bound computed from the window width.
  useLayoutEffect(() => {
    const row = ref.current?.parentElement;
    if (!row || typeof ResizeObserver === "undefined") return;
    setRowWidth(row.getBoundingClientRect().width);
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) setRowWidth(entry.contentRect.width);
    });
    observer.observe(row);
    return () => observer.disconnect();
  }, [ref]);
  return resolvePreviewPanelMaxWidth(rowWidth);
}
