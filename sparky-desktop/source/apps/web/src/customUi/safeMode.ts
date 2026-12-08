/**
 * Safe mode for Sparky's custom UI.
 *
 * When a customization breaks the screen (for example, hiding Settings), press
 * Ctrl+Alt+Shift+U to turn safe mode on or off. Safe mode is a flag in local storage,
 * checked before any custom CSS or JavaScript is applied, followed by a reload. The
 * shortcut listener is installed by the app shell, not by the customization, so custom
 * CSS cannot remove it, and it works while the stored customization stays intact.
 */

export const CUSTOM_UI_SAFE_MODE_STORAGE_KEY = "sparky.customUi.safeMode";

export interface KeyboardShortcutEvent {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly metaKey: boolean;
}

export interface SafeModeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function isCustomUiSafeModeEnabled(storage: SafeModeStorage | null): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(CUSTOM_UI_SAFE_MODE_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function isCustomUiSafeModeShortcut(event: KeyboardShortcutEvent): boolean {
  return (
    event.ctrlKey &&
    event.altKey &&
    event.shiftKey &&
    !event.metaKey &&
    event.key.toLowerCase() === "u"
  );
}

/** Flips safe mode and returns the new state. The caller reloads the page. */
export function toggleCustomUiSafeMode(storage: SafeModeStorage): boolean {
  const next = !isCustomUiSafeModeEnabled(storage);
  if (next) {
    storage.setItem(CUSTOM_UI_SAFE_MODE_STORAGE_KEY, "1");
  } else {
    storage.removeItem(CUSTOM_UI_SAFE_MODE_STORAGE_KEY);
  }
  return next;
}
