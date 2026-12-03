import { createFileRoute, redirect } from "@tanstack/react-router";

import { TeamChatPage } from "../components/teams/TeamChatPage";

function TeamChatRoute() {
  const { teamId } = Route.useParams();
  return <TeamChatPage teamId={teamId} />;
}

export const Route = createFileRoute("/teams/$teamId/chat")({
  beforeLoad: async ({ context }) => {
    if (
      context.authGateState.status !== "authenticated" &&
      context.authGateState.status !== "hosted-static"
    ) {
      throw redirect({ to: "/", replace: true });
    }
  },
  component: TeamChatRoute,
});
