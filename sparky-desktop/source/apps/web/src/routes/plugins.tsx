import { createFileRoute, redirect } from "@tanstack/react-router";

import { isFlash } from "../flash";

import { PluginsPage } from "../components/plugins/PluginsPage";

export const Route = createFileRoute("/plugins")({
  beforeLoad: async ({ context }) => {
    // Sparky Flash drops this page (see FLASH.md).
    if (isFlash) {
      throw redirect({ to: "/", replace: true });
    }
    if (
      context.authGateState.status !== "authenticated" &&
      context.authGateState.status !== "hosted-static"
    ) {
      throw redirect({ to: "/", replace: true });
    }
  },
  component: PluginsPage,
});
