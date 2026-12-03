import { createFileRoute } from "@tanstack/react-router";

import { TeamsSettingsPanel } from "../components/settings/TeamsSettingsPanel";

export const Route = createFileRoute("/settings/teams")({
  component: TeamsSettingsPanel,
});
