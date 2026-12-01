import { useClientSettings, useUpdateClientSettings } from "../../hooks/useSettings";
import { APP_LANGUAGES, languageFromSelectValue, translate } from "../../language";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SettingsPageContainer, SettingsRow } from "./settingsLayout";

export function LanguageSettingsPanel() {
  const language = useClientSettings((settings) => settings.language);
  const updateSettings = useUpdateClientSettings();
  const t = (text: string) => translate(language, text);

  return (
    <SettingsPageContainer className="max-w-2xl gap-5">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight">{t("Language")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("Choose the language Sparky uses for its interface.")}
        </p>
      </header>
      <SettingsRow
        title={t("Interface language")}
        description={t("Changes are saved automatically and apply across this device.")}
        control={
          <Select
            value={language}
            items={APP_LANGUAGES.map((option) => ({
              value: option.value,
              label: `${option.nativeName} · ${option.englishName}`,
            }))}
            onValueChange={(value) => {
              const next = languageFromSelectValue(value);
              if (next) {
                updateSettings({ language: next });
              }
            }}
          >
            <SelectTrigger
              size="sm"
              className="w-full sm:w-56"
              aria-label={t("Interface language")}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectPopup align="end">
              {APP_LANGUAGES.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  <span lang={option.value} dir={option.direction}>
                    {option.nativeName}{" "}
                    <span className="text-muted-foreground">· {option.englishName}</span>
                  </span>
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        }
      />
      <p className="text-xs text-muted-foreground">{t("Partial translation notice")}</p>
    </SettingsPageContainer>
  );
}
