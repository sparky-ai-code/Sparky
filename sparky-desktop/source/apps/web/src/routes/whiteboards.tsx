import { createFileRoute, redirect } from "@tanstack/react-router";

import { WhiteboardPage } from "../components/whiteboard/WhiteboardPage";

export const Route = createFileRoute("/whiteboards")({
  beforeLoad: async ({ context }) => {
    if (
      context.authGateState.status !== "authenticated" &&
      context.authGateState.status !== "hosted-static"
    ) {
      throw redirect({ to: "/", replace: true });
    }
  },
  component: WhiteboardPage,
});
