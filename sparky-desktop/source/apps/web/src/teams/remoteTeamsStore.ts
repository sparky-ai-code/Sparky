import { create } from "zustand";

import { toastManager } from "../components/ui/toast";
import { failResult, okResult, type ActionResult, type TeamsActions } from "./teamsActions";
import {
  TeamsApiError,
  messageFromEvent,
  teamsApi,
  teamsRequest,
  type TeamEventDto,
  type TeamSnapshotDto,
} from "./teamsApi";
import type { Team, TeamInvite } from "./teamsModel";

const MAX_MESSAGES = 500;
const LIST_REFRESH_MS = 15_000;
const RETRY_MS = 3_000;

interface RemoteState {
  readonly teams: ReadonlyArray<Team>;
  readonly invites: ReadonlyArray<TeamInvite>;
  /** Username the *server* verified from the token. Authoritative for membership. */
  readonly serverUsername: string | null;
  readonly syncError: { readonly code: string; readonly message: string } | null;
}

export const useRemoteTeamsStore = create<RemoteState>(() => ({
  teams: [],
  invites: [],
  serverUsername: null,
  syncError: null,
}));

const set = useRemoteTeamsStore.setState;
const seqs = new Map<string, number>();
const pollers = new Map<string, AbortController>();
let inboxPoller: AbortController | null = null;

function toTeam(snapshot: TeamSnapshotDto): Team {
  const { seq: _seq, you: _you, yourRole: _role, ...team } = snapshot;
  return team;
}

function upsertTeam(team: Team): void {
  set((state) => {
    const exists = state.teams.some((candidate) => candidate.id === team.id);
    return {
      teams: exists
        ? state.teams.map((candidate) => (candidate.id === team.id ? team : candidate))
        : [...state.teams, team],
    };
  });
}

function dropTeam(teamId: string): void {
  pollers.get(teamId)?.abort();
  pollers.delete(teamId);
  seqs.delete(teamId);
  set((state) => ({ teams: state.teams.filter((team) => team.id !== teamId) }));
}

export async function refreshTeam(teamId: string): Promise<void> {
  const snapshot = await teamsApi.snapshot(teamId);
  seqs.set(teamId, Math.max(seqs.get(teamId) ?? 0, snapshot.seq));
  upsertTeam(toTeam(snapshot));
}

/** Applies a batch of events. Exported for tests. */
export function applyEvents(
  team: Team,
  events: ReadonlyArray<TeamEventDto>,
): {
  team: Team;
  needsRefresh: boolean;
} {
  let messages = team.messages;
  let needsRefresh = false;
  for (const event of events) {
    const message = messageFromEvent(event);
    if (message) {
      if (!messages.some((existing) => existing.id === message.id)) {
        messages = [...messages, message].slice(-MAX_MESSAGES);
      }
    } else if (event.type === "state.changed") {
      needsRefresh = true;
    }
  }
  return { team: messages === team.messages ? team : { ...team, messages }, needsRefresh };
}

function ensurePoller(teamId: string): void {
  if (pollers.has(teamId)) return;
  const controller = new AbortController();
  pollers.set(teamId, controller);
  void (async () => {
    while (!controller.signal.aborted) {
      try {
        const after = seqs.get(teamId) ?? 0;
        const result = await teamsApi.events(teamId, after, controller.signal);
        if (controller.signal.aborted) return;
        if (result.events.length === 0) continue;
        seqs.set(teamId, Math.max(seqs.get(teamId) ?? 0, result.seq));
        const current = useRemoteTeamsStore.getState().teams.find((team) => team.id === teamId);
        if (!current) continue;
        const applied = applyEvents(current, result.events);
        if (applied.team !== current) upsertTeam(applied.team);
        if (applied.needsRefresh) await refreshTeam(teamId);
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof TeamsApiError && error.status === 404) {
          // Removed from the team, or it was deleted.
          dropTeam(teamId);
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
      }
    }
  })();
}

/**
 * Long-polls the caller's invite version. Invitees are not team members, so
 * their invites never appear in a team's event log; this is how they hear about
 * an invite within seconds rather than at the next list refresh. The cursor is
 * local to this loop, so a stale refresh from an earlier session cannot move it.
 */
function ensureInboxPoller(startAfter: number): void {
  if (inboxPoller) return;
  const controller = new AbortController();
  inboxPoller = controller;
  void (async () => {
    let after = startAfter;
    while (!controller.signal.aborted) {
      try {
        const result = await teamsApi.invitesChanged(after, controller.signal);
        if (controller.signal.aborted) return;
        if (result.version > after) {
          after = result.version;
          void refreshAll();
        }
      } catch {
        if (controller.signal.aborted) return;
        await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
      }
    }
  })();
}

/**
 * Re-reads the team list and invites. Resolves to the invite version to resume
 * from, or `null` when the read failed or the server predates invite versions
 * (the 15s list refresh still covers those).
 */
export async function refreshAll(): Promise<number | null> {
  try {
    const list = await teamsApi.list();
    const ids = new Set(list.teams.map((team) => team.id));
    for (const id of [...pollers.keys()]) if (!ids.has(id)) dropTeam(id);
    set({
      serverUsername: list.username,
      syncError: null,
      invites: list.invites.map(
        (invite): TeamInvite => ({
          id: invite.id,
          teamId: invite.teamId,
          teamName: invite.teamName,
          fromUsername: invite.fromUsername,
          toUsername: list.username,
          createdAt: invite.createdAt,
          status: "pending",
        }),
      ),
    });
    const known = new Set(useRemoteTeamsStore.getState().teams.map((team) => team.id));
    await Promise.all(
      [...ids].filter((id) => !known.has(id)).map((id) => refreshTeam(id).catch(() => undefined)),
    );
    set((state) => ({ teams: state.teams.filter((team) => ids.has(team.id)) }));
    for (const id of ids) ensurePoller(id);
    return typeof list.inboxVersion === "number" ? list.inboxVersion : null;
  } catch (error) {
    if (error instanceof TeamsApiError) {
      set({ syncError: { code: error.code, message: error.message } });
    }
    return null;
  }
}

/** Starts syncing; returns a stop function. Safe to call again after stop. */
export function startRemoteSync(): () => void {
  let stopped = false;
  const sync = () => {
    void refreshAll().then((inboxVersion) => {
      // Only after a list the server accepted: a 401/403 here would otherwise
      // make the invite poll retry every few seconds.
      if (!stopped && inboxVersion !== null) ensureInboxPoller(inboxVersion);
    });
  };
  sync();
  const timer = setInterval(() => {
    if (!stopped) sync();
  }, LIST_REFRESH_MS);
  return () => {
    stopped = true;
    clearInterval(timer);
    inboxPoller?.abort();
    inboxPoller = null;
    for (const controller of pollers.values()) controller.abort();
    pollers.clear();
    seqs.clear();
    set({ teams: [], invites: [], serverUsername: null, syncError: null });
  };
}

async function run<T>(
  operation: () => Promise<T>,
  options: { quiet?: boolean } = {},
): Promise<ActionResult<T>> {
  try {
    return okResult(await operation());
  } catch (error) {
    const message =
      error instanceof TeamsApiError
        ? error.message
        : "Couldn't reach the Teams service. Try again.";
    if (!options.quiet) toastManager.add({ type: "error", title: message });
    return failResult(message);
  }
}

const t = (teamId: string, path = "") => `/v1/teams/${teamId}${path}`;
const after = (teamId: string) => refreshTeam(teamId);

export const remoteTeamsActions: TeamsActions = {
  createTeam: (name) =>
    run(
      async () => {
        const created = await teamsRequest<TeamSnapshotDto>("POST", "/v1/teams", { name });
        await refreshAll();
        return { id: created.id };
      },
      { quiet: true },
    ),
  deleteTeam: (teamId) =>
    run(async () => {
      await teamsRequest("DELETE", t(teamId));
      dropTeam(teamId);
    }),
  leaveTeam: (teamId) =>
    run(async () => {
      await teamsRequest("POST", t(teamId, "/leave"), {});
      dropTeam(teamId);
    }),
  invite: (teamId, _from, toUsername) =>
    run(
      async () => {
        const created = await teamsRequest<{ id: string }>("POST", t(teamId, "/invites"), {
          username: toUsername,
        });
        return { id: created.id };
      },
      { quiet: true },
    ),
  respondToInvite: (inviteId, accept, consent) =>
    run(async () => {
      await teamsRequest("POST", `/v1/invites/${inviteId}/respond`, {
        accept,
        ...(consent ? { consent } : {}),
      });
      await refreshAll();
    }),
  updateConsent: (teamId, _username, patch) =>
    run(async () => {
      await teamsRequest("PATCH", t(teamId, "/consent"), patch);
      await after(teamId);
    }),
  sendMessage: (teamId, _author, text) =>
    run(async () => {
      await teamsRequest("POST", t(teamId, "/messages"), { text });
    }),
  setFeatureEnabled: (teamId, featureId, enabled) =>
    run(async () => {
      await teamsRequest("PATCH", t(teamId, `/features/${featureId}`), { enabled });
      await after(teamId);
    }),
  removeFeature: (teamId, featureId) =>
    run(async () => {
      await teamsRequest("DELETE", t(teamId, `/features/${featureId}`));
      await after(teamId);
    }),
  setDefaultModel: (teamId, model) =>
    run(async () => {
      await teamsRequest("PATCH", t(teamId), { defaultModel: model });
      await after(teamId);
    }),
  setShareNotesWithReplies: (teamId, enabled) =>
    run(async () => {
      await teamsRequest("PATCH", t(teamId, "/reply-settings"), { shareNotesWithReplies: enabled });
      await after(teamId);
    }),
  addSubscription: (teamId, input) =>
    run(async () => {
      await teamsRequest("POST", t(teamId, "/subscriptions"), {
        provider: input.provider,
        plan: input.plan,
      });
      await after(teamId);
    }),
  setSubscriptionEnabled: (teamId, subscriptionId, enabled) =>
    run(async () => {
      await teamsRequest("PATCH", t(teamId, `/subscriptions/${subscriptionId}`), { enabled });
      await after(teamId);
    }),
  removeSubscription: (teamId, subscriptionId) =>
    run(async () => {
      await teamsRequest("DELETE", t(teamId, `/subscriptions/${subscriptionId}`));
      await after(teamId);
    }),
  addProject: (teamId, repo) =>
    run(
      async () => {
        const added = await teamsRequest<{ repo: string }>("POST", t(teamId, "/projects"), {
          repo,
        });
        await after(teamId);
        return { repo: added.repo };
      },
      { quiet: true },
    ),
  removeProject: (teamId, projectId) =>
    run(async () => {
      await teamsRequest("DELETE", t(teamId, `/projects/${projectId}`));
      await after(teamId);
    }),
  deleteProfileNote: (teamId, noteId) =>
    run(async () => {
      await teamsRequest("DELETE", t(teamId, `/notes/${noteId}`));
      await after(teamId);
    }),
  clearProfileNotes: (teamId) =>
    run(async () => {
      await teamsRequest("DELETE", t(teamId, "/notes"));
      await after(teamId);
    }),
  setThreadStatus: (teamId, threadId, _username, status) =>
    run(async () => {
      await teamsRequest("PATCH", t(teamId, `/threads/${threadId}`), { status });
      await after(teamId);
    }),
};
