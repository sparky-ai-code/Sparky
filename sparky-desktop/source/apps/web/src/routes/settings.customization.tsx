import { createFileRoute } from "@tanstack/react-router";

import { CustomizationSettingsPanel } from "../components/settings/CustomizationSettings";

function SettingsCustomizationRoute() {
  return <CustomizationSettingsPanel />;
}

export const Route = createFileRoute("/settings/customization")({
  component: SettingsCustomizationRoute,
});
