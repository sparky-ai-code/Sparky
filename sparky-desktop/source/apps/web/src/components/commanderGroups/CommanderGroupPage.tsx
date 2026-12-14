import { useCommanderGroups } from "../../hooks/useCommanderGroups";
import { CommanderGroupChatView } from "./CommanderGroupChatView";
import { useCommanderGroupEvents } from "./useCommanderGroupEvents";

/** One group opened as a chat. Looks the group up, then renders its event stream. */
export function CommanderGroupPage(props: { readonly groupId: string }) {
  const { groupId } = props;
  const groups = useCommanderGroups();
  const group = groups.groups.find((candidate) => candidate.id === groupId);
  const stream = useCommanderGroupEvents(groupId);

  if (!group) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-sm text-muted-foreground">
        {groups.groups.length === 0 ? "Loading group…" : "This group no longer exists."}
      </div>
    );
  }

  return <CommanderGroupChatView title={group.name} events={stream.events} onSend={stream.send} />;
}
