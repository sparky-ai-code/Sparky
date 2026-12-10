import type { AppLanguage } from "@sparky/contracts/settings";

export const APP_LANGUAGES: ReadonlyArray<{
  readonly value: AppLanguage;
  readonly nativeName: string;
  readonly englishName: string;
  readonly direction: "ltr" | "rtl";
}> = [
  { value: "en", nativeName: "English", englishName: "English", direction: "ltr" },
  { value: "ar", nativeName: "العربية", englishName: "Arabic", direction: "rtl" },
  { value: "es", nativeName: "Español", englishName: "Spanish", direction: "ltr" },
];

/**
 * Localized strings cover the settings navigation and the Language page only.
 * The rest of the app is still English. Keep the `en` keys as the source of
 * truth: `ar` and `es` must define exactly the same keys (see language.test.ts).
 */
export const TRANSLATIONS = {
  en: {
    Settings: "Settings",
    General: "General",
    "Computer use": "Computer use",
    Personalize: "Personalize",
    Appearance: "Appearance",
    Models: "Models",
    Plugins: "Plugins",
    MCP: "MCP",
    Memory: "Memory",
    Usage: "Usage",
    Keybindings: "Keybindings",
    Archive: "Archive",
    "Your workspace": "Your workspace",
    "AI & tools": "AI & tools",
    Preferences: "Preferences",
    Data: "Data",
    "Search settings": "Search settings",
    "Search settings sections": "Search settings sections",
    "No settings sections found.": "No settings sections found.",
    Back: "Back",
    Language: "Language",
    "Choose the language Sparky uses for its interface.":
      "Choose the language Sparky uses for its interface.",
    "Interface language": "Interface language",
    "Changes are saved automatically and apply across this device.":
      "Changes are saved automatically and apply across this device.",
    "Partial translation notice":
      "Translation is partial: settings navigation and this page are translated. The rest of Sparky is shown in English.",
  },
  ar: {
    Settings: "الإعدادات",
    General: "عام",
    "Computer use": "استخدام الكمبيوتر",
    Personalize: "التخصيص",
    Appearance: "المظهر",
    Models: "النماذج",
    Plugins: "الإضافات",
    MCP: "MCP",
    Memory: "الذاكرة",
    Usage: "الاستخدام",
    Keybindings: "اختصارات لوحة المفاتيح",
    Archive: "الأرشيف",
    "Your workspace": "مساحة عملك",
    "AI & tools": "الذكاء الاصطناعي والأدوات",
    Preferences: "التفضيلات",
    Data: "البيانات",
    "Search settings": "البحث في الإعدادات",
    "Search settings sections": "البحث في أقسام الإعدادات",
    "No settings sections found.": "لم يتم العثور على أقسام للإعدادات.",
    Back: "رجوع",
    Language: "اللغة",
    "Choose the language Sparky uses for its interface.": "اختر اللغة التي تستخدمها واجهة Sparky.",
    "Interface language": "لغة الواجهة",
    "Changes are saved automatically and apply across this device.":
      "تُحفظ التغييرات تلقائيًا وتُطبّق على هذا الجهاز.",
    "Partial translation notice":
      "الترجمة جزئية: يُترجم التنقل في الإعدادات وهذه الصفحة فقط. يظهر باقي Sparky بالإنجليزية.",
  },
  es: {
    Settings: "Configuración",
    General: "General",
    "Computer use": "Uso del ordenador",
    Personalize: "Personalización",
    Appearance: "Apariencia",
    Models: "Modelos",
    Plugins: "Complementos",
    MCP: "MCP",
    Memory: "Memoria",
    Usage: "Uso",
    Keybindings: "Atajos de teclado",
    Archive: "Archivo",
    "Your workspace": "Tu espacio de trabajo",
    "AI & tools": "IA y herramientas",
    Preferences: "Preferencias",
    Data: "Datos",
    "Search settings": "Buscar en la configuración",
    "Search settings sections": "Buscar secciones de configuración",
    "No settings sections found.": "No se encontraron secciones de configuración.",
    Back: "Volver",
    Language: "Idioma",
    "Choose the language Sparky uses for its interface.":
      "Elige el idioma de la interfaz de Sparky.",
    "Interface language": "Idioma de la interfaz",
    "Changes are saved automatically and apply across this device.":
      "Los cambios se guardan automáticamente y se aplican en este dispositivo.",
    "Partial translation notice":
      "La traducción es parcial: se traducen la navegación de la configuración y esta página. El resto de Sparky se muestra en inglés.",
  },
} satisfies Record<AppLanguage, Record<string, string>>;

export type TranslationKey = keyof typeof TRANSLATIONS.en;

/** localStorage mirror read by the inline script in index.html before first paint. Keep in sync. */
export const LANGUAGE_STORAGE_KEY = "sparky-language";

export function translate(language: AppLanguage, text: string): string {
  const dictionary: Readonly<Record<string, string>> = TRANSLATIONS[language];
  return dictionary[text] ?? text;
}

export function getLanguageDirection(language: AppLanguage): "ltr" | "rtl" {
  return APP_LANGUAGES.find((option) => option.value === language)?.direction ?? "ltr";
}

export function isAppLanguage(value: unknown): value is AppLanguage {
  return APP_LANGUAGES.some((option) => option.value === value);
}

/** Parses a value from the language <select>; returns null for anything unsupported. */
export function languageFromSelectValue(value: unknown): AppLanguage | null {
  return isAppLanguage(value) ? value : null;
}

export interface LanguageStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): LanguageStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function readStoredLanguage(
  storage: LanguageStorage | null = defaultStorage(),
): AppLanguage | null {
  try {
    const value = storage?.getItem(LANGUAGE_STORAGE_KEY) ?? null;
    return isAppLanguage(value) ? value : null;
  } catch {
    return null;
  }
}

export function writeStoredLanguage(
  language: AppLanguage,
  storage: LanguageStorage | null = defaultStorage(),
): void {
  try {
    storage?.setItem(LANGUAGE_STORAGE_KEY, language);
  } catch {
    // Storage may be unavailable; the persisted client setting remains authoritative.
  }
}

export function applyLanguageToDocument(
  root: { lang: string; dir: string },
  language: AppLanguage,
): void {
  root.lang = language;
  root.dir = getLanguageDirection(language);
}

/**
 * Applies the persisted language to the document and the localStorage mirror.
 * Does nothing until settings are hydrated, so the pre-hydration default never
 * overwrites the stored language already applied by index.html.
 */
export function syncLanguagePreference(input: {
  readonly hydrated: boolean;
  readonly language: AppLanguage;
  readonly root: { lang: string; dir: string };
  readonly storage?: LanguageStorage | null;
}): boolean {
  if (!input.hydrated) {
    return false;
  }
  applyLanguageToDocument(input.root, input.language);
  writeStoredLanguage(input.language, input.storage);
  return true;
}
