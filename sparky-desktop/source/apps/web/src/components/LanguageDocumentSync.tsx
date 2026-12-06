import { useEffect } from "react";

import { useClientSettings, useClientSettingsHydrated } from "../hooks/useSettings";
import { syncLanguagePreference } from "../language";

/** Mirrors the persisted language onto <html lang/dir> and the localStorage mirror. */
export function LanguageDocumentSync() {
  const language = useClientSettings((settings) => settings.language);
  const hydrated = useClientSettingsHydrated();

  useEffect(() => {
    syncLanguagePreference({ hydrated, language, root: document.documentElement });
  }, [hydrated, language]);

  return null;
}
