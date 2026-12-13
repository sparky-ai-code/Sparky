import { createFileRoute } from "@tanstack/react-router";

import { CommanderGroupPage } from "../components/commanderGroups/CommanderGroupPage";

function CommanderGroupRouteView() {
  const { groupId } = Route.useParams();
  return <CommanderGroupPage groupId={groupId} />;
}

export const Route = createFileRoute("/_chat/groups/$groupId")({
  component: CommanderGroupRouteView,
});
