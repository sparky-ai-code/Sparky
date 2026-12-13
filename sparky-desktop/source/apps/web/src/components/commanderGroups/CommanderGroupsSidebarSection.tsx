import { PlusIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";

import { useCommanderActions } from "../../hooks/useCommanderActions";
import { useCommanderGroups } from "../../hooks/useCommanderGroups";
import { SidebarGroup, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "../ui/sidebar";
import { CommanderGroupAvatarStack } from "./CommanderGroupAvatarStack";
import { CommanderGroupCreateDialog, type CommanderChoice } from "./CommanderGroupCreateDialog";

/**
 * Sidebar section listing Commander groups, each with its member icons stacked.
 * Hidden until the user has at least one Commander, since a group needs members.
 */
export function CommanderGroupsSidebarSection(props: {
  readonly threads: readonly { readonly id: string; readonly title: string }[];
}) {
  const { threads } = props;
  const navigate = useNavigate();
  const commanders = useCommanderActions();
  const groups = useCommanderGroups();
  const [createOpen, setCreateOpen] = useState(false);

  const choices: CommanderChoice[] = useMemo(
    () =>
      threads.flatMap((thread) => {
        const icon = commanders.commanderIcons.get(thread.id);
        return icon ? [{ threadId: thread.id, title: thread.title, icon }] : [];
      }),
    [commanders.commanderIcons, threads],
  );

  if (choices.length === 0) return null;

  const openGroup = (groupId: string) => {
    void navigate({ to: "/groups/$groupId", params: { groupId } });
  };

  return (
    <SidebarGroup className="px-2 py-2">
      <div className="mb-1 flex items-center justify-between pl-2 pr-1.5">
        <span className="text-[10px] font-medium tracking-wider text-muted-foreground/60">Groups</span>
        <button
          type="button"
          aria-label="New group"
          onClick={() => setCreateOpen(true)}
          className="inline-flex size-5 items-center justify-center rounded-md text-muted-foreground/70 hover:bg-accent hover:text-foreground"
        >
          <PlusIcon className="size-3.5" aria-hidden="true" />
        </button>
      </div>
      <SidebarMenu>
        {groups.groups.map((group) => {
          const members = group.commanderIds.flatMap((threadId) => {
            const icon = commanders.commanderIcons.get(threadId);
            return icon ? [{ threadId, icon }] : [];
          });
          return (
            <SidebarMenuItem key={group.id}>
              <SidebarMenuButton
                size="sm"
                aria-label={`Open group ${group.name}`}
                className="gap-2 px-2 py-1.5 text-muted-foreground/80 hover:bg-accent hover:text-foreground focus-visible:ring-0"
                onClick={() => openGroup(group.id)}
              >
                <span className="flex-1 truncate text-left text-xs">{group.name}</span>
                {members.length > 0 ? (
                  <CommanderGroupAvatarStack members={members} label={`${members.length} Commanders`} />
                ) : null}
              </SidebarMenuButton>
            </SidebarMenuItem>
          );
        })}
      </SidebarMenu>
      <CommanderGroupCreateDialog
        open={createOpen}
        commanders={choices}
        onOpenChange={setCreateOpen}
        onCreated={(group) => openGroup(group.id)}
      />
    </SidebarGroup>
  );
}
