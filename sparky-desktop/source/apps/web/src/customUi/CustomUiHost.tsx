import { useEffect } from "react";

import { usePrimarySettings } from "../hooks/useSettings";
import { applyCustomUi, type CustomUiSource } from "./customUiRuntime";
import {
  isCustomUiSafeModeEnabled,
  isCustomUiSafeModeShortcut,
  toggleCustomUiSafeMode,
} from "./safeMode";

const NO_CUSTOM_UI: CustomUiSource = { revision: -1, css: "", js: "", jsApproved: false };

function localStorageOrNull(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Keeps Sparky's custom CSS and JavaScript in sync with server settings. The server
 * pushes settings changes, so an edit made by the agent in a chat applies live.
 *
 * In safe mode nothing is applied, and Ctrl+Alt+Shift+U toggles safe mode. The shortcut
 * is listened for here, in the app shell, so custom CSS cannot hide or disable it.
 */
export function CustomUiHost() {
  const source = usePrimarySettings((settings) => settings.uiCustomization);
  useEffect(() => {
    const safeMode = isCustomUiSafeModeEnabled(localStorageOrNull());
    applyCustomUi(safeMode ? NO_CUSTOM_UI : source);
  }, [source]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isCustomUiSafeModeShortcut(event)) return;
      const storage = localStorageOrNull();
      if (!storage) return;
      event.preventDefault();
      toggleCustomUiSafeMode(storage);
      window.location.reload();
    };
    // Capture phase on window: this runs before any element handler a stylesheet or
    // script could interfere with.
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, []);

  return null;
}
