import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { Atom } from "effect/unstable/reactivity";
import { ListChecksIcon } from "lucide-react";
import { useContext, useEffect, useMemo, useState } from "react";
import { useAccountState } from "../../account/AccountAuthProvider";
import { isElectron } from "../../env";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useProjects } from "../../state/entities";
import { useEnvironments } from "../../state/environments";
import { environmentShell } from "../../state/shell";
import { environmentThreadDetails, environmentThreadShells } from "../../state/threads";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useThreadSelectionStore } from "../../threadSelectionStore";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { SidebarMenuButton, SidebarMenuItem, useSidebar } from "../ui/sidebar";
import { quietCompletionKey } from "./focusedCompletion";
import { CatchUpList } from "./CatchUpList";
import {
  attentionRows,
  CatchUpSchema,
  deviceKey,
  emptyPreferences,
  entrySearch,
  MAX_CHATS,
  results,
  signals,
  visibleChats,
  type Entry,
  type Preferences,
} from "./catchUp";

// Wake the view, never the agent. Re-evaluate on resume and schedule only the
// nearest due reminder. A long delay must not overflow setTimeout.
function useReminderClock(reminders: Preferences["reminders"]) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!reminders.length) return;
    const refresh = () => setNow(Date.now());
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    let next = Infinity;
    for (const { at } of reminders) if (at > now) next = Math.min(next, at);
    const timer = Number.isFinite(next)
      ? window.setTimeout(refresh, Math.min(86_400_000, Math.max(0, next - Date.now())))
      : undefined;
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [reminders, now]);
  return now;
}

function DesktopPreference({ userId }: { userId: string | null }) {
  const [quiet, setQuiet] = useLocalStorage(quietCompletionKey(userId), false, Schema.Boolean);
  return (
    <label className="mb-3 flex items-center gap-2 text-xs">
      <input type="checkbox" checked={quiet} onChange={(event) => setQuiet(event.target.checked)} />
      Mute completion banners only for the chat I’m viewing
    </label>
  );
}

function AccountCatchUp({ userId }: { userId: string | null }) {
  const storageKey = deviceKey(userId);
  const [open, setOpen] = useState(false);
  const [stale, setStale] = useState(false);
  const [state, update] = useLocalStorage(storageKey, emptyPreferences, CatchUpSchema);
  const now = useReminderClock(state.reminders);
  const { isMobile, setOpenMobile } = useSidebar();
  const navigate = useNavigate();
  const registry = useContext(RegistryContext);
  const projects = useProjects();
  const { environments, isReady } = useEnvironments();
  const { followed, reminders } = state;
  const view = useMemo(
    () =>
      Atom.make((get) => {
        const selected = new Set(followed.slice(0, MAX_CHATS));
        const dueChats = new Set(
          reminders.filter((r) => r.at <= now && selected.has(r.chatKey)).map((r) => r.chatKey),
        );
        // No thread subscriptions or sorting for the ordinary closed sidebar.
        if (!open && !dueChats.size)
          return { chats: [], entries: [], unavailable: [], pendingDetails: 0 };
        const active = isReady
          ? environments.filter(
              (env) => get(environmentShell.stateValueAtom(env.environmentId)).status === "live",
            )
          : [];
        const live = new Map(active.map((env) => [env.environmentId, env.label]));
        const unavailable = environments
          .filter((env) => !live.has(env.environmentId))
          .map((env) => env.label);
        if (!isReady || !environments.length) unavailable.push("Environment list");
        const chats = visibleChats(projects, get(environmentThreadShells.threadShellsAtom), live);
        const entries = open ? chats.flatMap(signals) : [];
        let pendingDetails = 0;
        // Only follow opt-in, currently visible chats. Do not subscribe when
        // closed unless a due reminder needs its source revalidated for the badge.
        for (const chat of chats) {
          if (!selected.has(chat.key) || (!open && !dueChats.has(chat.key))) continue;
          const synced = get(environmentThreadDetails.statusAtom(chat.ref)) === "live";
          const current = results(
            chat,
            synced ? get(environmentThreadDetails.detailAtom(chat.ref)) : null,
            synced,
            reminders,
          );
          if (current) entries.push(...current);
          else pendingDetails++;
        }
        return { chats, entries, unavailable, pendingDetails };
      }),
    [environments, followed, isReady, now, open, projects, reminders],
  );
  const snapshot = useAtomValue(view);
  const rows = useMemo(() => attentionRows(snapshot.entries, state, now), [snapshot, state, now]);
  const due = rows.filter((row) => row.due).length;
  function openSource(entry: Entry) {
    // Recheck after a disconnect, removal, hidden transition or replaced reply.
    const current = registry.get(view).entries.find((item) => item.key === entry.key);
    if (
      !current ||
      (entry.kind === "result" &&
        (current.kind !== "result" || current.messageId !== entry.messageId))
    ) {
      setStale(true);
      return;
    }
    useThreadSelectionStore.getState().clearSelection();
    setOpen(false);
    if (isMobile) setOpenMobile(false);
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(current.chat.ref),
      search: entrySearch(current, Date.now() + "-" + Math.random().toString(36).slice(2)),
    });
  }

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        size="sm"
        className="sidebar-row-action gap-2 px-2 py-1.5 text-muted-foreground/80 hover:bg-accent hover:text-foreground"
        data-testid="sidebar-catch-up"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setStale(false);
          setOpen(true);
        }}
      >
        <ListChecksIcon aria-hidden="true" className="size-3.5" />
        <span className="flex-1 truncate text-left text-xs">Catch up</span>
        {due > 0 && <span className="text-xs font-medium tabular-nums">{due} due</span>}
      </SidebarMenuButton>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogPopup className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Catch up</DialogTitle>
            <DialogDescription>
              Open questions, plans and failures from live projects. Follow chats for recent
              results. Your choices stay on this device.
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            {open && isElectron && <DesktopPreference userId={userId} />}
            {stale && (
              <p role="status" className="mb-2 text-xs">
                That entry changed or is no longer available.
              </p>
            )}
            {open && (
              <CatchUpList
                {...snapshot}
                rows={rows}
                preferences={state}
                update={update}
                onOpen={openSource}
              />
            )}
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </SidebarMenuItem>
  );
}

export function CatchUp() {
  const account = useAccountState();
  if (account.status === "loading" || account.status === "error") return null;
  const userId = account.user?.id ?? null;
  return <AccountCatchUp key={deviceKey(userId)} userId={userId} />;
}
