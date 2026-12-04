import { useLocation, useNavigate } from "@tanstack/react-router";
import {
  BellIcon,
  ChevronRightIcon,
  FolderIcon,
  FolderOpenIcon,
  MessagesSquareIcon,
  PlusIcon,
  UsersIcon,
} from "lucide-react";
import { memo, useEffect, useMemo, useState } from "react";

import { cn } from "../../lib/utils";
import { findMember, type Team, type TeamInvite } from "../../teams/teamsModel";
import { startRemoteSync } from "../../teams/remoteTeamsStore";
import { TEAMS_BACKEND_MISSING } from "../../teams/teamsApi";
import { useTeamsStore } from "../../teams/teamsStore";
import { useSyncTeamProjectsToMemory } from "../../teams/useTeamIntegrations";
import { useTeamIdentity } from "../../teams/useTeamIdentity";
import { Button } from "../ui/button";
import {
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "../ui/sidebar";
import { toastManager } from "../ui/toast";
import { SparkyRequestRunner } from "./SparkyRequestRunner";
import { JoinTeamDialog } from "./JoinTeamDialog";

const NOTIFIED_KEY = "sparky:teams:notified-invites:v1";
const THREAD_STATUS_LABEL = { queued: "Queued", started: "Started", declined: "Declined" } as const;

function TeamFolder({ team, username }: { readonly team: Team; readonly username: string }) {
  const navigate = useNavigate();
  const pathname = useLocation({ select: (location) => location.pathname });
  const { isMobile, setOpenMobile } = useSidebar();
  const [open, setOpen] = useState(true);
  const chatPath = `/teams/${team.id}/chat`;
  const openChat = () => {
    if (isMobile) setOpenMobile(false);
    void navigate({ to: "/teams/$teamId/chat", params: { teamId: team.id } });
  };
  const myThreads = team.threads.filter((thread) => username in thread.assignees);
  const pending = myThreads.filter((thread) => thread.assignees[username] === "queued").length;
  const Icon = open ? FolderOpenIcon : FolderIcon;

  return (
    <li data-testid={`sidebar-team-${team.id}`} className="group/team">
      <div className="flex items-center gap-0.5">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs font-medium text-muted-foreground/90 outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronRightIcon
            className={cn("size-3 shrink-0 transition-transform", open && "rotate-90")}
          />
          <Icon className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{team.name}</span>
          {pending > 0 ? (
            <span className="rounded-full bg-primary/15 px-1.5 text-[10px] text-primary">
              {pending}
            </span>
          ) : null}
        </button>
        <button
          type="button"
          aria-label={`Open ${team.name} team chat`}
          data-testid={`sidebar-team-chat-${team.id}`}
          onClick={openChat}
          className={cn(
            "inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground/70 outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
            pathname === chatPath && "bg-accent text-foreground",
          )}
        >
          <MessagesSquareIcon className="size-3.5" />
        </button>
      </div>
      {open ? (
        <ul className="ml-4 mt-0.5 flex flex-col gap-0.5 border-l border-border/60 pl-2">
          <li>
            <button
              type="button"
              onClick={openChat}
              className={cn(
                "flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs text-muted-foreground/80 outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                pathname === chatPath && "bg-accent text-foreground",
              )}
            >
              <MessagesSquareIcon className="size-3 shrink-0" />
              Team chat
            </button>
          </li>
          {team.threads.slice(0, 8).map((thread) => {
            const status = thread.assignees[username];
            return (
              <li key={thread.id}>
                <button
                  type="button"
                  onClick={openChat}
                  title={thread.prompt}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs text-muted-foreground/80 outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span
                    className={cn(
                      "size-1.5 shrink-0 rounded-full",
                      status === "queued" ? "bg-primary" : "bg-muted-foreground/40",
                    )}
                  />
                  <span className="min-w-0 flex-1 truncate">{thread.title}</span>
                  {status ? (
                    <span className="text-[10px] text-muted-foreground/60">
                      {THREAD_STATUS_LABEL[status]}
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </li>
  );
}

function InviteRow({
  invite,
  onReview,
  onDecline,
}: {
  readonly invite: TeamInvite;
  readonly onReview: () => void;
  readonly onDecline: () => void;
}) {
  return (
    <li
      data-testid="sidebar-team-invite"
      className="rounded-lg border border-primary/30 bg-primary/8 p-2 text-xs"
    >
      <div className="flex items-start gap-2">
        <BellIcon className="mt-0.5 size-3.5 shrink-0 text-primary" />
        <p className="min-w-0 flex-1 leading-5 text-foreground">
          <span className="font-medium">@{invite.fromUsername}</span> invited you to{" "}
          <span className="font-medium">{invite.teamName}</span>
        </p>
      </div>
      <div className="mt-2 flex justify-end gap-1.5">
        <Button size="xs" variant="ghost" onClick={onDecline}>
          Decline
        </Button>
        <Button size="xs" onClick={onReview}>
          Review
        </Button>
      </div>
    </li>
  );
}

export const TeamsSidebarSection = memo(function TeamsSidebarSection() {
  const navigate = useNavigate();
  const identity = useTeamIdentity();
  const username = identity.status === "signed-in" ? identity.username : null;
  const teams = useTeamsStore((state) => state.teams);
  const invites = useTeamsStore((state) => state.invites);
  const respondToInvite = useTeamsStore((state) => state.respondToInvite);
  const [reviewing, setReviewing] = useState<TeamInvite | null>(null);

  // One sync session per signed-in identity when the hosted backend is active.
  const syncKey =
    identity.status === "signed-in" && identity.backend === "remote"
      ? identity.source === "preview"
        ? `preview:${identity.username}`
        : "clerk"
      : null;
  useEffect(() => (syncKey === null ? undefined : startRemoteSync()), [syncKey]);

  useSyncTeamProjectsToMemory(username);

  const myTeams = useMemo(
    () => (username ? teams.filter((team) => findMember(team, username)) : []),
    [teams, username],
  );
  const pendingInvites = useMemo(
    () =>
      username
        ? invites.filter((invite) => invite.toUsername === username && invite.status === "pending")
        : [],
    [invites, username],
  );

  const openTeamsSettings = () => void navigate({ to: "/settings/teams" });

  // Notify once per invite on this machine (the sidebar row stays until answered).
  useEffect(() => {
    if (pendingInvites.length === 0) return;
    let notified: string[] = [];
    try {
      notified = JSON.parse(window.localStorage.getItem(NOTIFIED_KEY) ?? "[]") as string[];
    } catch {
      notified = [];
    }
    const fresh = pendingInvites.filter((invite) => !notified.includes(invite.id));
    if (fresh.length === 0) return;
    window.localStorage.setItem(
      NOTIFIED_KEY,
      JSON.stringify([...notified, ...fresh.map((i) => i.id)]),
    );
    for (const invite of fresh) {
      toastManager.add({
        type: "info",
        title: `@${invite.fromUsername} invited you to ${invite.teamName}`,
        description: "Review the invite in the Teams section of the sidebar.",
      });
    }
  }, [pendingInvites]);

  return (
    <SidebarGroup className="px-2 pt-1 pb-1" data-testid="sidebar-teams">
      {username !== null && identity.status === "signed-in" && identity.backend === "remote" ? (
        <SparkyRequestRunner />
      ) : null}
      <div className="mb-1 flex items-center justify-between pl-2 pr-1.5">
        <span className="text-[10px] font-medium tracking-wider text-muted-foreground/60">
          Teams
        </span>
        <button
          type="button"
          aria-label={username ? "Create or manage teams" : "Sign in to use Teams"}
          onClick={openTeamsSettings}
          className="inline-flex size-5 items-center justify-center rounded text-muted-foreground/60 outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <PlusIcon className="size-3.5" />
        </button>
      </div>
      {TEAMS_BACKEND_MISSING && username !== null ? (
        <p
          data-testid="sidebar-teams-unconnected"
          className="px-2 pb-1 text-[11px] leading-4 text-muted-foreground/70"
        >
          Teams is not connected in this build. Teams stay on this device, and invites cannot be
          sent.
        </p>
      ) : null}
      {username === null ? (
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="sm"
              data-testid="sidebar-teams-signin"
              className="gap-2 px-2 py-1.5 text-xs text-muted-foreground/80"
              onClick={openTeamsSettings}
            >
              <UsersIcon className="size-3.5" />
              <span className="flex-1 truncate text-left">Sign in to join a team</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      ) : (
        <ul className="flex flex-col gap-1">
          {pendingInvites.map((invite) => (
            <InviteRow
              key={invite.id}
              invite={invite}
              onReview={() => setReviewing(invite)}
              onDecline={() => respondToInvite(invite.id, false)}
            />
          ))}
          {myTeams.map((team) => (
            <TeamFolder key={team.id} team={team} username={username} />
          ))}
          {myTeams.length === 0 && pendingInvites.length === 0 ? (
            <li className="px-2 py-1 text-xs text-muted-foreground/60">
              No teams yet.{" "}
              <button
                type="button"
                className="underline-offset-2 hover:underline"
                onClick={openTeamsSettings}
              >
                Create one
              </button>
            </li>
          ) : null}
        </ul>
      )}
      <JoinTeamDialog
        invite={reviewing}
        open={reviewing !== null}
        onOpenChange={(open) => {
          if (!open) setReviewing(null);
        }}
        onJoin={(invite, consent) => {
          respondToInvite(invite.id, true, consent);
          setReviewing(null);
          toastManager.add({ type: "success", title: `Joined ${invite.teamName}` });
          void navigate({ to: "/teams/$teamId/chat", params: { teamId: invite.teamId } });
        }}
      />
    </SidebarGroup>
  );
});
