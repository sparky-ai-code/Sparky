import { describe, expect, it } from "vite-plus/test";

import { matchesSettingsNavSearch } from "./settingsNavSearch";

describe("settings navigation search", () => {
  it("returns every section for an empty or whitespace query", () => {
    expect(matchesSettingsNavSearch("Memory", "", "ar")).toBe(true);
    expect(matchesSettingsNavSearch("Memory", "   ", "en")).toBe(true);
  });

  it("matches the English label in English", () => {
    expect(matchesSettingsNavSearch("Keybindings", "key", "en")).toBe(true);
    expect(matchesSettingsNavSearch("Keybindings", "KEY", "en")).toBe(true);
    expect(matchesSettingsNavSearch("Keybindings", "usage", "en")).toBe(false);
  });

  it("matches the localized label in Arabic and Spanish", () => {
    expect(matchesSettingsNavSearch("Memory", "الذاكرة", "ar")).toBe(true);
    expect(matchesSettingsNavSearch("Keybindings", "لوحة المفاتيح", "ar")).toBe(true);
    expect(matchesSettingsNavSearch("Keybindings", "atajos", "es")).toBe(true);
  });

  it("still matches the English key while the interface is Arabic or Spanish", () => {
    expect(matchesSettingsNavSearch("Language", "language", "ar")).toBe(true);
    expect(matchesSettingsNavSearch("Keybindings", "keybindings", "es")).toBe(true);
  });

  it("does not match localized text in another language", () => {
    expect(matchesSettingsNavSearch("Memory", "الذاكرة", "en")).toBe(false);
    expect(matchesSettingsNavSearch("Memory", "memoria", "en")).toBe(false);
  });
});
