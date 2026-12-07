import { createFileRoute, redirect } from "@tanstack/react-router";

import { isFlash } from "../flash";

import { PullRequestsPage } from "../components/pullRequests/PullRequestsPage";

export const Route = createFileRoute("/pull-requests")({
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
  component: PullRequestsPage,
});
