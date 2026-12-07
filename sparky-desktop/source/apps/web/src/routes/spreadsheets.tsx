import { createFileRoute, redirect } from "@tanstack/react-router";

import { SpreadsheetPage } from "../components/spreadsheet/SpreadsheetPage";

export const Route = createFileRoute("/spreadsheets")({
  beforeLoad: async ({ context }) => {
    if (
      context.authGateState.status !== "authenticated" &&
      context.authGateState.status !== "hosted-static"
    ) {
      throw redirect({ to: "/", replace: true });
    }
  },
  component: SpreadsheetPage,
});
