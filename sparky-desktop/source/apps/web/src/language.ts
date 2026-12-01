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

const translations = {
  en: {
    "Settings": "Settings",
    "General": "General",
    "Computer use": "Computer use",
    "Personalize": "Personalize",
    "Appearance": "Appearance",
    "Models": "Models",
    "Plugins": "Plugins",
    "MCP": "MCP",
    "Memory": "Memory",
    "Usage": "Usage",
    "Keybindings": "Keybindings",
    "Archive": "Archive",
    "Your workspace": "Your workspace",
    "AI & tools": "AI & tools",
    "Preferences": "Preferences",
    "Data": "Data",
    "Search settings": "Search settings",
    "Search settings sections": "Search settings sections",
    "No settings sections found.": "No settings sections found.",
    "Back": "Back",
    "Language": "Language",
    "Choose the language Sparky uses for its interface.": "Choose the language Sparky uses for its interface.",
    "Interface language": "Interface language",
    "Changes are saved automatically and apply across this device.": "Changes are saved automatically and apply across this device.",
  },
  ar: {
    "Settings": "الإعدادات",
    "General": "عام",
    "Computer use": "استخدام الكمبيوتر",
    "Personalize": "التخصيص",
    "Appearance": "المظهر",
    "Models": "النماذج",
    "Plugins": "الإضافات",
    "MCP": "MCP",
    "Memory": "الذاكرة",
    "Usage": "الاستخدام",
    "Keybindings": "اختصارات لوحة المفاتيح",
    "Archive": "الأرشيف",
    "Your workspace": "مساحة عملك",
    "AI & tools": "الذكاء الاصطناعي والأدوات",
    "Preferences": "التفضيلات",
    "Data": "البيانات",
    "Search settings": "البحث في الإعدادات",
    "Search settings sections": "البحث في أقسام الإعدادات",
    "No settings sections found.": "لم يتم العثور على أقسام للإعدادات.",
    "Back": "رجوع",
    "Language": "اللغة",
    "Choose the language Sparky uses for its interface.": "اختر اللغة التي تستخدمها واجهة Sparky.",
    "Interface language": "لغة الواجهة",
    "Changes are saved automatically and apply across this device.": "تُحفظ التغييرات تلقائيًا وتُطبّق على هذا الجهاز.",
  },
  es: {
    "Settings": "Configuración",
    "General": "General",
    "Computer use": "Uso del ordenador",
    "Personalize": "Personalización",
    "Appearance": "Apariencia",
    "Models": "Modelos",
    "Plugins": "Complementos",
    "MCP": "MCP",
    "Memory": "Memoria",
    "Usage": "Uso",
    "Keybindings": "Atajos de teclado",
    "Archive": "Archivo",
    "Your workspace": "Tu espacio de trabajo",
    "AI & tools": "IA y herramientas",
    "Preferences": "Preferencias",
    "Data": "Datos",
    "Search settings": "Buscar en la configuración",
    "Search settings sections": "Buscar secciones de configuración",
    "No settings sections found.": "No se encontraron secciones de configuración.",
    "Back": "Volver",
    "Language": "Idioma",
    "Choose the language Sparky uses for its interface.": "Elige el idioma de la interfaz de Sparky.",
    "Interface language": "Idioma de la interfaz",
    "Changes are saved automatically and apply across this device.": "Los cambios se guardan automáticamente y se aplican en este dispositivo.",
  },
} satisfies Record<AppLanguage, Record<string, string>>;

export function translate(language: AppLanguage, text: string): string {
  return translations[language][text] ?? text;
}

export function getLanguageDirection(language: AppLanguage): "ltr" | "rtl" {
  return APP_LANGUAGES.find((option) => option.value === language)?.direction ?? "ltr";
}
