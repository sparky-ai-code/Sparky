import { createFileRoute } from "@tanstack/react-router";

import { LanguageSettingsPanel } from "../components/settings/LanguageSettings";

function SettingsLanguageRoute() {
  return <LanguageSettingsPanel />;
}

export const Route = createFileRoute("/settings/language")({
  component: SettingsLanguageRoute,
});
