import { useMemo } from "react";

import { useThreadShells } from "../../state/entities";
import { useCommanderActions } from "../../hooks/useCommanderActions";
import { useCommanderGroups } from "../../hooks/useCommanderGroups";
import { SidebarInset } from "../ui/sidebar";
import { CommanderGroupChatView } from "./CommanderGroupChatView";
import { useCommanderGroupEvents } from "./useCommanderGroupEvents";

/** One group opened as a chat. Looks the group up, then renders its event stream. */
export function CommanderGroupPage(props: { readonly groupId: string }) {
  const { groupId } = props;
  const groups = useCommanderGroups();
  const commanders = useCommanderActions();
  const threadShells = useThreadShells();
  const group = groups.groups.find((candidate) => candidate.id === groupId);
  const stream = useCommanderGroupEvents(groupId);

  // Same members the sidebar row stacks: active Commanders in the group, with their titles.
  const members = useMemo(() => {
    if (!group) return [];
    return group.commanderIds.flatMap((threadId) => {
      const icon = commanders.commanderIcons.get(threadId);
      if (!icon) return [];
      const title = threadShells.find((shell) => shell.id === threadId)?.title ?? "Commander";
      return [{ threadId, title, icon }];
    });
  }, [group, commanders.commanderIcons, threadShells]);

  if (!group) {
    return (
      <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none bg-background text-foreground">
        <div className="flex min-h-0 min-w-0 flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
          {groups.groups.length === 0 ? "Loading group…" : "This group no longer exists."}
        </div>
      </SidebarInset>
    );
  }

  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none bg-background text-foreground">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden bg-background">
        <CommanderGroupChatView
          title={group.name}
          members={members}
          events={stream.events}
          onSend={stream.send}
        />
      </div>
    </SidebarInset>
  );
}
