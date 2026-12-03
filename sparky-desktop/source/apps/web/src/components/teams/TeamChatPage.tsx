import { useNavigate } from "@tanstack/react-router";
import { BotIcon, SendHorizonalIcon, SettingsIcon, UsersIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";

import { cn } from "../../lib/utils";
import { mentionsSparky } from "../../teams/sparkyAgent";
import { findMember, type ChatMessage, type Team } from "../../teams/teamsModel";
import { useTeamsStore } from "../../teams/teamsStore";
import { useStartTeamThread } from "../../teams/useTeamIntegrations";
import { useTeamIdentity } from "../../teams/useTeamIdentity";
import { Button } from "../ui/button";
import { SidebarInset } from "../ui/sidebar";

function renderInline(text: string, onDarkBubble: boolean) {
  // Tiny, safe renderer: **bold**, `code` and @mentions. No HTML is ever injected.
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|@[a-z0-9][a-z0-9_-]{2,29})/gi);
  return parts.map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**"))
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code key={index} className="rounded bg-muted px-1 py-0.5 text-[0.85em]">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("@")) {
      return (
        <span
          key={index}
          className={cn(
            "rounded px-0.5 font-medium",
            onDarkBubble
              ? "bg-primary-foreground/20 text-primary-foreground"
              : part.toLowerCase() === "@sparky"
                ? "bg-primary/15 text-primary"
                : "bg-accent text-foreground",
          )}
        >
          {part}
        </span>
      );
    }
    return <span key={index}>{part}</span>;
  });
}

function MessageRow({ message, mine }: { readonly message: ChatMessage; readonly mine: boolean }) {
  const isSparky = message.author.kind === "sparky";
  const name = message.author.kind === "sparky" ? "Sparky" : `@${message.author.username}`;
  return (
    <div className={cn("flex gap-2.5", mine && "flex-row-reverse")} data-testid="team-chat-message">
      <div
        className={cn(
          "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
          isSparky ? "bg-primary text-primary-foreground" : "bg-accent text-foreground",
        )}
        aria-hidden="true"
      >
        {isSparky ? <BotIcon className="size-4" /> : name.charAt(1).toUpperCase()}
      </div>
      <div className={cn("max-w-[78%] min-w-0", mine && "text-right")}>
        <div className="mb-0.5 text-[11px] text-muted-foreground">
          {name} ·{" "}
          {new Date(message.createdAt).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </div>
        <div
          className={cn(
            "inline-block whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-left text-sm leading-6",
            isSparky
              ? "border border-primary/30 bg-primary/8"
              : mine
                ? "bg-primary/90 text-primary-foreground"
                : "bg-muted",
          )}
        >
          {renderInline(message.text, mine && !isSparky)}
        </div>
      </div>
    </div>
  );
}

function ThreadQueue({ team, username }: { readonly team: Team; readonly username: string }) {
  const startThread = useStartTeamThread();
  const setThreadStatus = useTeamsStore((state) => state.setThreadStatus);
  if (team.threads.length === 0) {
    return (
      <p className="text-xs leading-5 text-muted-foreground">
        No team threads yet. Try{" "}
        <code>@Sparky start a thread for @{username} fix the flaky test</code>.
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-2">
      {team.threads.map((thread) => {
        const status = thread.assignees[username];
        return (
          <li key={thread.id} className="rounded-lg border border-border/70 p-2.5 text-xs">
            <p className="font-medium text-foreground">{thread.title}</p>
            <p className="mt-0.5 text-muted-foreground">
              by @{thread.createdBy} →{" "}
              {Object.keys(thread.assignees)
                .map((u) => `@${u}`)
                .join(", ") || "nobody"}
            </p>
            {thread.skipped.length > 0 ? (
              <p className="mt-0.5 text-warning-foreground">
                Skipped (not allowed): {thread.skipped.map((u) => `@${u}`).join(", ")}
              </p>
            ) : null}
            {status === "queued" ? (
              <div className="mt-2 flex gap-1.5">
                <Button size="xs" onClick={() => void startThread(team, thread, username)}>
                  Start on this machine
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => setThreadStatus(team.id, thread.id, username, "declined")}
                >
                  Decline
                </Button>
              </div>
            ) : status ? (
              <p className="mt-1 text-muted-foreground">You: {status}</p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export function TeamChatPage({ teamId }: { readonly teamId: string }) {
  const navigate = useNavigate();
  const identity = useTeamIdentity();
  const username = identity.status === "signed-in" ? identity.username : null;
  const team = useTeamsStore((state) => state.teams.find((candidate) => candidate.id === teamId));
  const sendMessage = useTeamsStore((state) => state.sendMessage);
  const [draft, setDraft] = useState("");
  const endRef = useRef<HTMLDivElement | null>(null);
  const messageCount = team?.messages.length ?? 0;

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messageCount]);

  const isMember = useMemo(
    () => (team && username ? Boolean(findMember(team, username)) : false),
    [team, username],
  );

  if (!team || !username || !isMember) {
    return (
      <SidebarInset className="h-dvh items-center justify-center bg-background text-foreground">
        <div className="max-w-sm space-y-3 p-6 text-center">
          <UsersIcon className="mx-auto size-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            {username
              ? "This team doesn't exist or you're not a member."
              : "Sign in to open team chat."}
          </p>
          <Button size="sm" onClick={() => void navigate({ to: "/settings/teams" })}>
            Open Teams settings
          </Button>
        </div>
      </SidebarInset>
    );
  }

  const send = () => {
    if (!draft.trim()) return;
    sendMessage(team.id, username, draft);
    setDraft("");
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      send();
    }
  };

  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden bg-background text-foreground">
      <div className="flex min-h-0 flex-1" data-testid="team-chat-page">
        <section className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center gap-3 border-b border-border/60 px-5 pt-12 pb-3 sm:pt-4">
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-base font-semibold">{team.name}</h1>
              <p className="truncate text-xs text-muted-foreground">
                {team.members.map((m) => `@${m.username}`).join(", ")} · @Sparky uses{" "}
                {team.defaultModel}
              </p>
            </div>
            <Button
              size="xs"
              variant="outline"
              onClick={() => void navigate({ to: "/settings/teams" })}
            >
              <SettingsIcon className="size-3.5" /> Team settings
            </Button>
          </header>
          <div
            className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4"
            role="log"
            aria-live="polite"
          >
            {team.messages.map((message) => (
              <MessageRow
                key={message.id}
                message={message}
                mine={message.author.kind === "member" && message.author.username === username}
              />
            ))}
            <div ref={endRef} />
          </div>
          <div className="border-t border-border/60 p-3">
            <div className="flex items-end gap-2 rounded-2xl border border-input bg-muted/40 p-2 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20">
              <textarea
                value={draft}
                onChange={(event) => setDraft(event.currentTarget.value)}
                onKeyDown={onKeyDown}
                rows={1}
                aria-label="Message the team"
                data-testid="team-chat-input"
                placeholder="Message the team — mention @Sparky to ask for help"
                className="max-h-40 min-h-8 flex-1 resize-none bg-transparent px-2 py-1 text-sm outline-none placeholder:text-muted-foreground"
              />
              <Button
                size="icon-sm"
                aria-label="Send message"
                data-testid="team-chat-send"
                disabled={!draft.trim()}
                onClick={send}
              >
                <SendHorizonalIcon className="size-4" />
              </Button>
            </div>
            <p className="mt-1.5 px-1 text-[11px] text-muted-foreground">
              {mentionsSparky(draft)
                ? "@Sparky will respond to this message."
                : "Tip: type @Sparky help to see what it can do."}
            </p>
          </div>
        </section>
        <aside className="hidden w-72 shrink-0 flex-col gap-3 overflow-y-auto border-l border-border/60 p-4 lg:flex">
          <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Team threads
          </h2>
          <ThreadQueue team={team} username={username} />
        </aside>
      </div>
    </SidebarInset>
  );
}
