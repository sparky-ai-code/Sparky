import { describe, expect, it } from "vite-plus/test";

import {
  APP_LANGUAGES,
  LANGUAGE_STORAGE_KEY,
  type LanguageStorage,
  TRANSLATIONS,
  applyLanguageToDocument,
  getLanguageDirection,
  languageFromSelectValue,
  readStoredLanguage,
  syncLanguagePreference,
  translate,
  writeStoredLanguage,
} from "./language";

function createMemoryStorage(initial: Record<string, string> = {}): LanguageStorage & {
  readonly values: Map<string, string>;
} {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
}

describe("interface languages", () => {
  it("offers English, Arabic, and Spanish with the correct writing direction", () => {
    expect(APP_LANGUAGES.map(({ value }) => value)).toEqual(["en", "ar", "es"]);
    expect(getLanguageDirection("en")).toBe("ltr");
    expect(getLanguageDirection("ar")).toBe("rtl");
    expect(getLanguageDirection("es")).toBe("ltr");
  });

  it("includes reviewed translations for the language-selection interface", () => {
    expect(translate("ar", "Language")).toBe("اللغة");
    expect(translate("es", "Language")).toBe("Idioma");
    expect(translate("ar", "Choose the language Sparky uses for its interface.")).toBe(
      "اختر اللغة التي تستخدمها واجهة Sparky.",
    );
    expect(translate("es", "Choose the language Sparky uses for its interface.")).toBe(
      "Elige el idioma de la interfaz de Sparky.",
    );
  });

  it("falls back to the English key for untranslated text", () => {
    expect(translate("ar", "Not a real key")).toBe("Not a real key");
  });

  it("keeps ar and es translation keys in exact parity with en", () => {
    const enKeys = Object.keys(TRANSLATIONS.en).sort();
    expect(Object.keys(TRANSLATIONS.ar).sort()).toEqual(enKeys);
    expect(Object.keys(TRANSLATIONS.es).sort()).toEqual(enKeys);
  });

  it("never ships an empty translation value", () => {
    for (const dictionary of [TRANSLATIONS.en, TRANSLATIONS.ar, TRANSLATIONS.es]) {
      for (const value of Object.values(dictionary)) {
        expect(value.trim().length).toBeGreaterThan(0);
      }
    }
  });
});

describe("language selection", () => {
  it("accepts only supported language values from the select", () => {
    expect(languageFromSelectValue("ar")).toBe("ar");
    expect(languageFromSelectValue("es")).toBe("es");
    expect(languageFromSelectValue("fr")).toBeNull();
    expect(languageFromSelectValue(null)).toBeNull();
  });

  it("persists the selected language to the localStorage mirror and reads it back", () => {
    const storage = createMemoryStorage();
    writeStoredLanguage("ar", storage);
    expect(storage.values.get(LANGUAGE_STORAGE_KEY)).toBe("ar");
    expect(readStoredLanguage(storage)).toBe("ar");
  });

  it("ignores invalid or missing stored values", () => {
    expect(readStoredLanguage(createMemoryStorage())).toBeNull();
    expect(readStoredLanguage(createMemoryStorage({ [LANGUAGE_STORAGE_KEY]: "fr" }))).toBeNull();
    expect(readStoredLanguage(null)).toBeNull();
  });

  it("does not throw when storage is unavailable", () => {
    const throwingStorage: LanguageStorage = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    };
    expect(readStoredLanguage(throwingStorage)).toBeNull();
    expect(() => writeStoredLanguage("es", throwingStorage)).not.toThrow();
  });
});

describe("document language sync", () => {
  it("sets lang and dir on the document root, including RTL for Arabic", () => {
    const root = { lang: "en", dir: "ltr" };
    applyLanguageToDocument(root, "ar");
    expect(root).toEqual({ lang: "ar", dir: "rtl" });
    applyLanguageToDocument(root, "es");
    expect(root).toEqual({ lang: "es", dir: "ltr" });
  });

  it("does nothing before settings hydrate, so the stored language is not overwritten", () => {
    const root = { lang: "ar", dir: "rtl" };
    const storage = createMemoryStorage({ [LANGUAGE_STORAGE_KEY]: "ar" });
    const applied = syncLanguagePreference({
      hydrated: false,
      language: "en",
      root,
      storage,
    });
    expect(applied).toBe(false);
    expect(root).toEqual({ lang: "ar", dir: "rtl" });
    expect(storage.values.get(LANGUAGE_STORAGE_KEY)).toBe("ar");
  });

  it("applies the hydrated language and refreshes the mirror once hydrated", () => {
    const root = { lang: "en", dir: "ltr" };
    const storage = createMemoryStorage();
    const applied = syncLanguagePreference({ hydrated: true, language: "ar", root, storage });
    expect(applied).toBe(true);
    expect(root).toEqual({ lang: "ar", dir: "rtl" });
    expect(readStoredLanguage(storage)).toBe("ar");
  });
});
