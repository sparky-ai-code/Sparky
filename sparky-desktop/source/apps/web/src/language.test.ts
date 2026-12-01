import { describe, expect, it } from "vite-plus/test";

import { APP_LANGUAGES, getLanguageDirection, translate } from "./language";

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
});
