import { useMemo } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";

import { remoteTeamsActions, useRemoteTeamsStore } from "./remoteTeamsStore";
import { learnFromMessage, mentionsSparky, runSparky } from "./sparkyAgent";
import { failResult, okResult, type TeamsActions } from "./teamsActions";
import { TEAMS_BACKEND_MISSING } from "./teamsApi";
import { useTeamIdentity } from "./useTeamIdentity";
import {
  DEFAULT_CONSENT,
  createTeam,
  findMember,
  newId,
  normalizeRepo,
  normalizeUsername,
  type ChatMessage,
  type MemberConsent,
  type SubscriptionProvider,
  type Team,
  type TeamInvite,
  type TeamThreadStatus,
} from "./teamsModel";

/**
 * Draft persistence: teams live in localStorage so the whole flow (create,
 * invite, join, chat, @Sparky) works end to end in one browser profile with
 * several tabs. The action surface below is what a hosted backend has to
 * implement; see docs/teams/teams-v1-design.md.
 */
export const TEAMS_STORAGE_KEY = "sparky:teams:v1";

interface TeamsState {
  readonly teams: ReadonlyArray<Team>;
  readonly invites: ReadonlyArray<TeamInvite>;
  createTeam: (name: string, ownerUsername: string) => string | null;
  deleteTeam: (teamId: string) => void;
  leaveTeam: (teamId: string, username: string) => void;
  invite: (teamId: string, from: string, toUsername: string) => string | null;
  respondToInvite: (inviteId: string, accept: boolean, consent?: MemberConsent) => void;
  updateConsent: (teamId: string, username: string, patch: Partial<MemberConsent>) => void;
  sendMessage: (teamId: string, author: string, text: string) => void;
  setFeatureEnabled: (teamId: string, featureId: string, enabled: boolean) => void;
  removeFeature: (teamId: string, featureId: string) => void;
  setDefaultModel: (teamId: string, model: string) => void;
  setShareNotesWithReplies: (teamId: string, enabled: boolean) => void;
  addSubscription: (
    teamId: string,
    input: { provider: SubscriptionProvider; plan: string; ownerUsername: string },
  ) => void;
  setSubscriptionEnabled: (teamId: string, subscriptionId: string, enabled: boolean) => void;
  removeSubscription: (teamId: string, subscriptionId: string) => void;
  addProject: (teamId: string, repo: string, addedBy: string) => string | null;
  removeProject: (teamId: string, projectId: string) => void;
  deleteProfileNote: (teamId: string, noteId: string) => void;
  clearProfileNotes: (teamId: string, username: string) => void;
  setThreadStatus: (
    teamId: string,
    threadId: string,
    username: string,
    status: TeamThreadStatus,
  ) => void;
}

function mapTeam(teams: ReadonlyArray<Team>, teamId: string, fn: (team: Team) => Team): Team[] {
  return teams.map((team) => (team.id === teamId ? fn(team) : team));
}

export const useLocalTeamsStore = create<TeamsState>()(
  persist(
    (set, get) => ({
      teams: [],
      invites: [],

      createTeam: (name, ownerUsername) => {
        const trimmed = name.trim();
        if (!trimmed) return null;
        const team = createTeam({ name: trimmed, ownerUsername });
        set((state) => ({ teams: [...state.teams, team] }));
        return team.id;
      },

      deleteTeam: (teamId) =>
        set((state) => ({
          teams: state.teams.filter((team) => team.id !== teamId),
          invites: state.invites.filter((invite) => invite.teamId !== teamId),
        })),

      leaveTeam: (teamId, username) =>
        set((state) => {
          const name = normalizeUsername(username);
          const next = mapTeam(state.teams, teamId, (team) => ({
            ...team,
            members: team.members.filter((member) => member.username !== name),
            // Leaving also removes what the member shared and what was learned.
            subscriptions: team.subscriptions.filter((sub) => sub.ownerUsername !== name),
            profileNotes: team.profileNotes.filter((note) => note.username !== name),
          }));
          return { teams: next.filter((team) => team.members.length > 0) };
        }),

      invite: (teamId, from, toUsername) => {
        const to = normalizeUsername(toUsername);
        const team = get().teams.find((candidate) => candidate.id === teamId);
        if (!team || !to || findMember(team, to)) return null;
        const duplicate = get().invites.some(
          (invite) =>
            invite.teamId === teamId && invite.toUsername === to && invite.status === "pending",
        );
        if (duplicate) return null;
        const invite: TeamInvite = {
          id: newId("inv"),
          teamId,
          teamName: team.name,
          fromUsername: normalizeUsername(from),
          toUsername: to,
          createdAt: Date.now(),
          status: "pending",
        };
        set((state) => ({ invites: [...state.invites, invite] }));
        return invite.id;
      },

      respondToInvite: (inviteId, accept, consent = DEFAULT_CONSENT) =>
        set((state) => {
          const invite = state.invites.find((candidate) => candidate.id === inviteId);
          if (!invite || invite.status !== "pending") return state;
          const invites = state.invites.map((candidate) =>
            candidate.id === inviteId
              ? { ...candidate, status: accept ? ("accepted" as const) : ("declined" as const) }
              : candidate,
          );
          if (!accept) return { ...state, invites };
          return {
            invites,
            teams: mapTeam(state.teams, invite.teamId, (team) =>
              findMember(team, invite.toUsername)
                ? team
                : {
                    ...team,
                    members: [
                      ...team.members,
                      {
                        username: invite.toUsername,
                        role: "member",
                        joinedAt: Date.now(),
                        consent,
                      },
                    ],
                  },
            ),
          };
        }),

      updateConsent: (teamId, username, patch) =>
        set((state) => ({
          teams: mapTeam(state.teams, teamId, (team) => {
            const name = normalizeUsername(username);
            const members = team.members.map((member) =>
              member.username === name
                ? { ...member, consent: { ...member.consent, ...patch } }
                : member,
            );
            // Opting out of sharing withdraws that member's subscriptions from use.
            const subscriptions =
              patch.shareSubscription === false
                ? team.subscriptions.map((sub) =>
                    sub.ownerUsername === name ? { ...sub, enabled: false } : sub,
                  )
                : team.subscriptions;
            // Opting out of learning forgets what was learned.
            const profileNotes =
              patch.learnProfile === false
                ? team.profileNotes.filter((note) => note.username !== name)
                : team.profileNotes;
            return { ...team, members, subscriptions, profileNotes };
          }),
        })),

      sendMessage: (teamId, author, text) => {
        const body = text.trim();
        if (!body) return;
        const me = normalizeUsername(author);
        set((state) => ({
          teams: mapTeam(state.teams, teamId, (team) => {
            if (!findMember(team, me)) return team;
            const message: ChatMessage = {
              id: newId("msg"),
              author: { kind: "member", username: me },
              text: body,
              createdAt: Date.now(),
            };
            let next: Team = learnFromMessage(
              { ...team, messages: [...team.messages, message] },
              message,
            );
            if (mentionsSparky(body)) {
              const outcome = runSparky(next, me, body);
              next = {
                ...outcome.team,
                messages: [
                  ...outcome.team.messages,
                  {
                    id: newId("msg"),
                    author: { kind: "sparky" },
                    text: outcome.reply,
                    createdAt: Date.now() + 1,
                  },
                ],
              };
            }
            return next;
          }),
        }));
      },

      setFeatureEnabled: (teamId, featureId, enabled) =>
        set((state) => ({
          teams: mapTeam(state.teams, teamId, (team) => ({
            ...team,
            features: team.features.map((f) => (f.id === featureId ? { ...f, enabled } : f)),
          })),
        })),

      removeFeature: (teamId, featureId) =>
        set((state) => ({
          teams: mapTeam(state.teams, teamId, (team) => ({
            ...team,
            features: team.features.filter((f) => f.id !== featureId || f.kind === "builtin"),
          })),
        })),

      setDefaultModel: (teamId, model) =>
        set((state) => ({
          teams: mapTeam(state.teams, teamId, (team) => ({ ...team, defaultModel: model })),
        })),
      setShareNotesWithReplies: (teamId, enabled) =>
        set((state) => ({
          teams: mapTeam(state.teams, teamId, (team) => ({ ...team, shareNotesWithReplies: enabled })),
        })),

      addSubscription: (teamId, input) =>
        set((state) => ({
          teams: mapTeam(state.teams, teamId, (team) => {
            const owner = findMember(team, input.ownerUsername);
            if (!owner) return team;
            return {
              ...team,
              subscriptions: [
                ...team.subscriptions,
                {
                  id: newId("sub"),
                  provider: input.provider,
                  plan: input.plan.trim() || "Plus",
                  ownerUsername: owner.username,
                  // Only usable once the owner has agreed to share.
                  enabled: owner.consent.shareSubscription,
                },
              ],
            };
          }),
        })),

      setSubscriptionEnabled: (teamId, subscriptionId, enabled) =>
        set((state) => ({
          teams: mapTeam(state.teams, teamId, (team) => ({
            ...team,
            subscriptions: team.subscriptions.map((sub) => {
              if (sub.id !== subscriptionId) return sub;
              const owner = findMember(team, sub.ownerUsername);
              return { ...sub, enabled: enabled && Boolean(owner?.consent.shareSubscription) };
            }),
          })),
        })),

      removeSubscription: (teamId, subscriptionId) =>
        set((state) => ({
          teams: mapTeam(state.teams, teamId, (team) => ({
            ...team,
            subscriptions: team.subscriptions.filter((sub) => sub.id !== subscriptionId),
          })),
        })),

      addProject: (teamId, repo, addedBy) => {
        const normalized = normalizeRepo(repo);
        if (!normalized) return null;
        const team = get().teams.find((candidate) => candidate.id === teamId);
        if (!team || team.projects.some((p) => p.repo.toLowerCase() === normalized.toLowerCase())) {
          return null;
        }
        set((state) => ({
          teams: mapTeam(state.teams, teamId, (current) => ({
            ...current,
            projects: [
              ...current.projects,
              {
                id: newId("proj"),
                repo: normalized,
                addedBy: normalizeUsername(addedBy),
                addedAt: Date.now(),
              },
            ],
          })),
        }));
        return normalized;
      },

      removeProject: (teamId, projectId) =>
        set((state) => ({
          teams: mapTeam(state.teams, teamId, (team) => ({
            ...team,
            projects: team.projects.filter((project) => project.id !== projectId),
          })),
        })),

      deleteProfileNote: (teamId, noteId) =>
        set((state) => ({
          teams: mapTeam(state.teams, teamId, (team) => ({
            ...team,
            profileNotes: team.profileNotes.filter((note) => note.id !== noteId),
          })),
        })),

      clearProfileNotes: (teamId, username) =>
        set((state) => ({
          teams: mapTeam(state.teams, teamId, (team) => ({
            ...team,
            profileNotes: team.profileNotes.filter(
              (note) => note.username !== normalizeUsername(username),
            ),
          })),
        })),

      setThreadStatus: (teamId, threadId, username, status) =>
        set((state) => ({
          teams: mapTeam(state.teams, teamId, (team) => ({
            ...team,
            threads: team.threads.map((thread) =>
              thread.id === threadId && normalizeUsername(username) in thread.assignees
                ? {
                    ...thread,
                    assignees: { ...thread.assignees, [normalizeUsername(username)]: status },
                  }
                : thread,
            ),
          })),
        })),
    }),
    {
      name: TEAMS_STORAGE_KEY,
      version: 1,
      partialize: (state) => ({ teams: state.teams, invites: state.invites }),
    },
  ),
);

// Keep several tabs/windows of the same profile in sync, which is what makes
// the invite -> notification -> join flow demonstrable without a backend.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === TEAMS_STORAGE_KEY) void useLocalTeamsStore.persist.rehydrate();
  });
}

// ---- backend selection ---------------------------------------------------

const local = () => useLocalTeamsStore.getState();
const done = okResult(undefined);

/** Local (dev) store behind the same async interface as the hosted API. */
export const localTeamsActions: TeamsActions = {
  createTeam: async (name, owner) => {
    const id = local().createTeam(name, owner);
    return id ? okResult({ id }) : failResult("Enter a team name.");
  },
  deleteTeam: async (teamId) => (local().deleteTeam(teamId), done),
  leaveTeam: async (teamId, username) => (local().leaveTeam(teamId, username), done),
  invite: async (teamId, from, to) => {
    // A local invite would only ever exist in this browser. Refuse it rather than report "Invite sent".
    if (TEAMS_BACKEND_MISSING) {
      return failResult("Teams is not connected in this build, so invites cannot be sent.");
    }
    const id = local().invite(teamId, from, to);
    return id
      ? okResult({ id })
      : failResult("That user is already on the team or already has a pending invite.");
  },
  respondToInvite: async (inviteId, accept, consent) => (
    local().respondToInvite(inviteId, accept, consent),
    done
  ),
  updateConsent: async (teamId, username, patch) => (
    local().updateConsent(teamId, username, patch),
    done
  ),
  sendMessage: async (teamId, author, text) => (local().sendMessage(teamId, author, text), done),
  setFeatureEnabled: async (teamId, id, enabled) => (
    local().setFeatureEnabled(teamId, id, enabled),
    done
  ),
  removeFeature: async (teamId, id) => (local().removeFeature(teamId, id), done),
  setDefaultModel: async (teamId, model) => (local().setDefaultModel(teamId, model), done),
  setShareNotesWithReplies: async (teamId, enabled) =>
    (local().setShareNotesWithReplies(teamId, enabled), done),
  addSubscription: async (teamId, input) => (local().addSubscription(teamId, input), done),
  setSubscriptionEnabled: async (teamId, id, enabled) => (
    local().setSubscriptionEnabled(teamId, id, enabled),
    done
  ),
  removeSubscription: async (teamId, id) => (local().removeSubscription(teamId, id), done),
  addProject: async (teamId, repo, by) => {
    const added = local().addProject(teamId, repo, by);
    return added
      ? okResult({ repo: added })
      : failResult("Enter a GitHub repo as owner/name that isn't already added.");
  },
  removeProject: async (teamId, id) => (local().removeProject(teamId, id), done),
  deleteProfileNote: async (teamId, id) => (local().deleteProfileNote(teamId, id), done),
  clearProfileNotes: async (teamId, username) => (
    local().clearProfileNotes(teamId, username),
    done
  ),
  setThreadStatus: async (teamId, threadId, username, status) => (
    local().setThreadStatus(teamId, threadId, username, status),
    done
  ),
};

export interface TeamsView extends TeamsActions {
  readonly teams: ReadonlyArray<Team>;
  readonly invites: ReadonlyArray<TeamInvite>;
}

/**
 * Teams state + actions from whichever backend is active: the hosted API when
 * it is configured and you're signed in, otherwise the local dev store.
 */
export function useTeamsStore<T>(selector: (view: TeamsView) => T): T {
  const identity = useTeamIdentity();
  const remote = identity.status === "signed-in" && identity.backend === "remote";
  const localTeams = useLocalTeamsStore((state) => state.teams);
  const localInvites = useLocalTeamsStore((state) => state.invites);
  const remoteTeams = useRemoteTeamsStore((state) => state.teams);
  const remoteInvites = useRemoteTeamsStore((state) => state.invites);
  const view = useMemo<TeamsView>(
    () =>
      remote
        ? { teams: remoteTeams, invites: remoteInvites, ...remoteTeamsActions }
        : { teams: localTeams, invites: localInvites, ...localTeamsActions },
    [remote, localTeams, localInvites, remoteTeams, remoteInvites],
  );
  return selector(view);
}
