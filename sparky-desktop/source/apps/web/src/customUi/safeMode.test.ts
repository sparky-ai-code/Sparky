import { describe, expect, it } from "vite-plus/test";

import {
  CUSTOM_UI_SAFE_MODE_STORAGE_KEY,
  isCustomUiSafeModeEnabled,
  isCustomUiSafeModeShortcut,
  toggleCustomUiSafeMode,
  type SafeModeStorage,
} from "./safeMode.ts";

function memoryStorage(): SafeModeStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

const shortcut = {
  key: "U",
  ctrlKey: true,
  altKey: true,
  shiftKey: true,
  metaKey: false,
};

describe("custom UI safe mode", () => {
  it("matches Ctrl+Alt+Shift+U only", () => {
    expect(isCustomUiSafeModeShortcut(shortcut)).toBe(true);
    expect(isCustomUiSafeModeShortcut({ ...shortcut, key: "u" })).toBe(true);
    expect(isCustomUiSafeModeShortcut({ ...shortcut, altKey: false })).toBe(false);
    expect(isCustomUiSafeModeShortcut({ ...shortcut, key: "t" })).toBe(false);
    expect(isCustomUiSafeModeShortcut({ ...shortcut, metaKey: true })).toBe(false);
  });

  it("toggles the flag on and off", () => {
    const storage = memoryStorage();
    expect(isCustomUiSafeModeEnabled(storage)).toBe(false);
    expect(toggleCustomUiSafeMode(storage)).toBe(true);
    expect(storage.data.get(CUSTOM_UI_SAFE_MODE_STORAGE_KEY)).toBe("1");
    expect(isCustomUiSafeModeEnabled(storage)).toBe(true);
    expect(toggleCustomUiSafeMode(storage)).toBe(false);
    expect(storage.data.has(CUSTOM_UI_SAFE_MODE_STORAGE_KEY)).toBe(false);
  });

  it("treats unavailable storage as off", () => {
    expect(isCustomUiSafeModeEnabled(null)).toBe(false);
    const throwing: SafeModeStorage = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => undefined,
      removeItem: () => undefined,
    };
    expect(isCustomUiSafeModeEnabled(throwing)).toBe(false);
  });
});
