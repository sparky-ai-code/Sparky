import { useEffect, useState } from "react";
import {
  DEFAULT_READ_ALOUD_SPEED,
  DEFAULT_READ_ALOUD_VOICE,
  DEFAULT_READ_ALOUD_WORD_PAUSE_MS,
  MAX_READ_ALOUD_SPEED,
  MAX_READ_ALOUD_WORD_PAUSE_MS,
  MIN_READ_ALOUD_SPEED,
} from "@sparky/contracts/settings";

import { useClientSettings, useUpdateClientSettings } from "../../hooks/useSettings";
import { translate } from "../../language";
import { READ_ALOUD_AVAILABLE, listReadAloudVoices } from "../../lib/readAloud/readAloudClient";
import { resolveReadAloudVoice } from "../../lib/readAloud/voiceOptions";
import {
  NumberField,
  NumberFieldDecrement,
  NumberFieldGroup,
  NumberFieldIncrement,
  NumberFieldInput,
} from "../ui/number-field";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import {
  SettingResetButton,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "./settingsLayout";

const SPEED_STEP = 0.05;
const WORD_PAUSE_STEP_MS = 10;

function clampSpeed(value: number): number {
  const stepped = Math.round(value / SPEED_STEP) * SPEED_STEP;
  return Math.min(MAX_READ_ALOUD_SPEED, Math.max(MIN_READ_ALOUD_SPEED, Number(stepped.toFixed(2))));
}

function clampWordPause(value: number): number {
  return Math.min(MAX_READ_ALOUD_WORD_PAUSE_MS, Math.max(0, Math.round(value)));
}

export function VoiceSettingsPanel() {
  const language = useClientSettings((settings) => settings.language);
  const voice = useClientSettings((settings) => settings.readAloudVoice);
  const speed = useClientSettings((settings) => settings.readAloudSpeed);
  const wordPauseMs = useClientSettings((settings) => settings.readAloudWordPauseMs);
  const updateSettings = useUpdateClientSettings();
  const t = (text: string) => translate(language, text);

  const [voices, setVoices] = useState<readonly string[] | null>(null);
  const [voicesError, setVoicesError] = useState<string | null>(null);

  useEffect(() => {
    if (!READ_ALOUD_AVAILABLE) {
      return;
    }
    let cancelled = false;
    listReadAloudVoices().then(
      (offered) => {
        if (!cancelled) {
          setVoices(offered);
        }
      },
      (error: unknown) => {
        if (!cancelled) {
          setVoicesError(error instanceof Error ? error.message : "Could not load voices.");
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  if (!READ_ALOUD_AVAILABLE) {
    return (
      <SettingsPageContainer className="max-w-2xl gap-5">
        <header className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight">{t("Voice")}</h1>
          <p className="text-sm text-muted-foreground">
            {t("Read aloud is not available in this browser.")}
          </p>
        </header>
      </SettingsPageContainer>
    );
  }

  const effectiveVoice = voices
    ? (resolveReadAloudVoice(voices, voice, DEFAULT_READ_ALOUD_VOICE) ?? voice)
    : voice;

  return (
    <SettingsPageContainer className="max-w-2xl gap-5">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight">{t("Voice")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("Choose how Sparky reads replies aloud.")}
        </p>
      </header>
      <SettingsSection title={t("Read aloud")}>
        <SettingsRow
          title={t("Voice")}
          description={t("The voices offered by the speech model.")}
          status={
            voicesError ? <span className="text-destructive">{voicesError}</span> : undefined
          }
          resetAction={
            voice !== DEFAULT_READ_ALOUD_VOICE ? (
              <SettingResetButton
                label={t("Voice")}
                onClick={() => updateSettings({ readAloudVoice: DEFAULT_READ_ALOUD_VOICE })}
              />
            ) : null
          }
          control={
            <Select
              value={effectiveVoice}
              disabled={!voices}
              items={(voices ?? [voice]).map((name) => ({ value: name, label: name }))}
              onValueChange={(value) => {
                if (typeof value === "string") {
                  updateSettings({ readAloudVoice: value });
                }
              }}
            >
              <SelectTrigger size="sm" className="w-full sm:w-56" aria-label={t("Voice")}>
                <SelectValue />
              </SelectTrigger>
              <SelectPopup align="end">
                {(voices ?? [voice]).map((name) => (
                  <SelectItem key={name} value={name}>
                    {name}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />
        <SettingsRow
          title={t("Speed")}
          description={t("How fast the reply is read. 1 is the normal pace.")}
          resetAction={
            speed !== DEFAULT_READ_ALOUD_SPEED ? (
              <SettingResetButton
                label={t("Speed")}
                onClick={() => updateSettings({ readAloudSpeed: DEFAULT_READ_ALOUD_SPEED })}
              />
            ) : null
          }
          control={
            <div className="flex items-center gap-2">
              <NumberField
                value={speed}
                min={MIN_READ_ALOUD_SPEED}
                max={MAX_READ_ALOUD_SPEED}
                step={SPEED_STEP}
                size="sm"
                className="w-32"
                onValueChange={(value: number | null) => {
                  if (value !== null) {
                    updateSettings({ readAloudSpeed: clampSpeed(value) });
                  }
                }}
              >
                <NumberFieldGroup>
                  <NumberFieldDecrement aria-label={t("Decrease read-aloud speed")} />
                  <NumberFieldInput aria-label={t("Read-aloud speed")} />
                  <NumberFieldIncrement aria-label={t("Increase read-aloud speed")} />
                </NumberFieldGroup>
              </NumberField>
              <span className="text-xs text-muted-foreground">×</span>
            </div>
          }
        />
        <SettingsRow
          title={t("Word spacing")}
          description={t(
            "Extra pause added between each word, in milliseconds. 0 keeps the model's own spacing.",
          )}
          resetAction={
            wordPauseMs !== DEFAULT_READ_ALOUD_WORD_PAUSE_MS ? (
              <SettingResetButton
                label={t("Word spacing")}
                onClick={() =>
                  updateSettings({ readAloudWordPauseMs: DEFAULT_READ_ALOUD_WORD_PAUSE_MS })
                }
              />
            ) : null
          }
          control={
            <div className="flex items-center gap-2">
              <NumberField
                value={wordPauseMs}
                min={0}
                max={MAX_READ_ALOUD_WORD_PAUSE_MS}
                step={WORD_PAUSE_STEP_MS}
                size="sm"
                className="w-32"
                onValueChange={(value: number | null) => {
                  if (value !== null) {
                    updateSettings({ readAloudWordPauseMs: clampWordPause(value) });
                  }
                }}
              >
                <NumberFieldGroup>
                  <NumberFieldDecrement aria-label={t("Decrease word spacing")} />
                  <NumberFieldInput aria-label={t("Word spacing in milliseconds")} />
                  <NumberFieldIncrement aria-label={t("Increase word spacing")} />
                </NumberFieldGroup>
              </NumberField>
              <span className="text-xs text-muted-foreground">ms</span>
            </div>
          }
        />
      </SettingsSection>
    </SettingsPageContainer>
  );
}
