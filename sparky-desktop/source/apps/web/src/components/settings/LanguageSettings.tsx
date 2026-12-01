import { useClientSettings, useUpdateClientSettings } from "../../hooks/useSettings";
import { APP_LANGUAGES, translate } from "../../language";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";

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
      <SettingsSection title={t("Interface language")} className="space-y-2">
        <SettingsRow
          title={t("Language")}
          description={t("Changes are saved automatically and apply across this device.")}
          control={
            <Select
              value={language}
              items={APP_LANGUAGES.map((option) => ({
                value: option.value,
                label: `${option.nativeName} · ${option.englishName}`,
              }))}
              onValueChange={(value) => {
                if (value === "en" || value === "ar" || value === "es") {
                  updateSettings({ language: value });
                }
              }}
            >
              <SelectTrigger size="sm" className="w-full sm:w-56" aria-label={t("Language")}>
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
      </SettingsSection>
      <div className="rounded-xl border border-border/70 bg-muted/25 p-4 text-sm text-muted-foreground">
        <p>{t("Changes are saved automatically and apply across this device.")}</p>
        <p className="mt-2 text-xs">
          {APP_LANGUAGES.find((option) => option.value === language)?.nativeName}
        </p>
      </div>
    </SettingsPageContainer>
  );
}
