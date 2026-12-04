import { createFileRoute } from "@tanstack/react-router";

import { LeaderSettingsPanel } from "../components/settings/LeaderSettingsPanel";

export const Route = createFileRoute("/settings/leader")({
  component: LeaderSettingsPanel,
});
