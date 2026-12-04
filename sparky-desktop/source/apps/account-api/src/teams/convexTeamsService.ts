import { api } from "../../convex/_generated/api.js";
import type { Result } from "../../convex/lib.js";
import type { MemberConsent } from "@sparky/shared/teamsModel";
import {
  TeamsError,
  type ClaimedSparkyRequest,
  type PendingSparkyRequests,
  type TeamListing,
  type TeamsActor,
  type TeamsService,
  type TeamSnapshot,
} from "./types.ts";

/**
 * The subset of the Convex client the adapter needs. `ConvexHttpClient` in the
 * Worker and `convexTest` in tests both satisfy it.
 */
export interface ConvexCaller {
  mutation(ref: unknown, args: Record<string, unknown>): Promise<unknown>;
  query(ref: unknown, args: Record<string, unknown>): Promise<unknown>;
}

const MAX_WAIT_MS = 25_000;
const POLL_INTERVAL_MS = 1_000;
const CONSENT_KEYS = [
  "allowSparkyThreads",
  "shareSubscription",
  "useTeamSubscriptions",
  "learnProfile",
] as const;

function unwrap<T>(result: unknown): T {
  const outcome = result as Result<T>;
  if (outcome.ok) return outcome.value;
  throw new TeamsError(outcome.status, outcome.code, outcome.message);
}

/** Keeps only known consent keys and rejects non-boolean values. */
export function pickConsent(input: unknown): Partial<MemberConsent> {
  const out: { -readonly [K in keyof MemberConsent]?: boolean } = {};
  if (input === undefined) return out;
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new TeamsError(400, "invalid_consent", "consent must be an object.");
  }
  for (const key of CONSENT_KEYS) {
    const value = (input as Record<string, unknown>)[key];
    if (value === undefined) continue;
    if (typeof value !== "boolean") throw new TeamsError(400, "invalid_consent", `${key} must be true or false.`);
    out[key] = value;
  }
  return out;
}

const identity = (actor: TeamsActor) => ({
  workerSecret: "",
  userId: actor.userId,
  username: actor.username,
});

/** Every Teams call goes through one Convex function; the worker adds identity and the shared secret. */
export function createConvexTeamsService(caller: ConvexCaller, workerSecret: string): TeamsService {
  const envelope = (actor: TeamsActor) => ({ ...identity(actor), workerSecret });
  const mutate = async <T>(ref: unknown, args: Record<string, unknown>) =>
    unwrap<T>(await caller.mutation(ref, args));
  const query = async <T>(ref: unknown, args: Record<string, unknown>) =>
    unwrap<T>(await caller.query(ref, args));

  const service: TeamsService = {
    list: async (actor) => query<TeamListing>(api.teams.list, envelope(actor)),
    snapshot: async (teamId, actor) => query<TeamSnapshot>(api.teams.snapshot, { ...envelope(actor), teamId }),
    createTeam: async (actor, name) => mutate<TeamSnapshot>(api.teams.createTeam, { ...envelope(actor), name }),
    deleteTeam: async (teamId, actor) => {
      await mutate(api.teams.deleteTeam, { ...envelope(actor), teamId });
    },
    leave: async (teamId, actor) => {
      await mutate(api.teams.leave, { ...envelope(actor), teamId });
    },
    invite: async (teamId, actor, username) =>
      mutate(api.teams.invite, { ...envelope(actor), teamId, toUsername: username }),
    respondToInvite: async (inviteId, actor, accept, consent) =>
      mutate(api.teams.respondToInvite, {
        ...envelope(actor),
        inviteId,
        accept,
        consent: pickConsent(consent),
      }),
    updateConsent: async (teamId, actor, patch) => {
      await mutate(api.teams.updateConsent, { ...envelope(actor), teamId, patch: pickConsent(patch) });
    },
    sendMessage: async (teamId, actor, text) => mutate(api.teams.sendMessage, { ...envelope(actor), teamId, text }),
    setFeatureEnabled: async (teamId, actor, featureId, enabled) => {
      await mutate(api.teams.setFeatureEnabled, { ...envelope(actor), teamId, featureId, enabled });
    },
    removeFeature: async (teamId, actor, featureId) => {
      await mutate(api.teams.removeFeature, { ...envelope(actor), teamId, featureId });
    },
    setShareNotesWithReplies: async (teamId, actor, enabled) => {
      await mutate(api.teams.setShareNotesWithReplies, { ...envelope(actor), teamId, enabled });
    },
    setDefaultModel: async (teamId, actor, model) => {
      await mutate(api.teams.setDefaultModel, { ...envelope(actor), teamId, model });
    },
    addSubscription: async (teamId, actor, input) =>
      mutate(api.teams.addSubscription, { ...envelope(actor), teamId, provider: input.provider, plan: input.plan }),
    setSubscriptionEnabled: async (teamId, actor, subscriptionId, enabled) => {
      await mutate(api.teams.setSubscriptionEnabled, { ...envelope(actor), teamId, subscriptionId, enabled });
    },
    removeSubscription: async (teamId, actor, subscriptionId) => {
      await mutate(api.teams.removeSubscription, { ...envelope(actor), teamId, subscriptionId });
    },
    addProject: async (teamId, actor, repo) => mutate(api.teams.addProject, { ...envelope(actor), teamId, repo }),
    removeProject: async (teamId, actor, projectId) => {
      await mutate(api.teams.removeProject, { ...envelope(actor), teamId, projectId });
    },
    deleteNote: async (teamId, actor, noteId) => {
      await mutate(api.teams.deleteNote, {
        ...envelope(actor),
        teamId,
        ...(noteId === null ? {} : { noteId }),
      });
    },
    setThreadStatus: async (teamId, actor, threadId, status) => {
      if (status !== "started" && status !== "declined") {
        throw new TeamsError(400, "invalid_status", "Status must be started or declined.");
      }
      await mutate(api.teams.setThreadStatus, { ...envelope(actor), teamId, threadId, status });
    },
    pendingSparkyRequests: (actor) =>
      query<PendingSparkyRequests>(api.teams.pendingSparkyRequests, envelope(actor)),
    claimSparkyRequest: (teamId, actor, requestId) =>
      mutate<ClaimedSparkyRequest>(api.teams.claimSparkyRequest, { ...envelope(actor), teamId, requestId }),
    completeSparkyRequest: async (teamId, actor, requestId, outcome) => {
      await mutate(api.teams.completeSparkyRequest, {
        ...envelope(actor),
        teamId,
        requestId,
        ...("text" in outcome ? { text: outcome.text } : { error: outcome.error }),
      });
    },
    events: async (teamId, actor, after, waitMs, signal) => {
      const deadline = Date.now() + Math.min(Math.max(waitMs, 0), MAX_WAIT_MS);
      for (;;) {
        const found = await query<{ events: Awaited<ReturnType<TeamsService["events"]>>["events"]; seq: number }>(
          api.teams.events,
          { ...envelope(actor), teamId, after },
        );
        if (found.events.length > 0) return found;
        const remaining = deadline - Date.now();
        if (remaining <= 0 || signal?.aborted) return { events: [], seq: after };
        await sleep(Math.min(POLL_INTERVAL_MS, remaining), signal);
      }
    },
    invitesChanged: async (actor, after, waitMs, signal) => {
      const deadline = Date.now() + Math.min(Math.max(waitMs, 0), MAX_WAIT_MS);
      for (;;) {
        const { version } = await query<{ version: number }>(
          api.teams.inboxVersion,
          envelope(actor),
        );
        if (version > after) return { version };
        const remaining = deadline - Date.now();
        if (remaining <= 0 || signal?.aborted) return { version: after };
        await sleep(Math.min(POLL_INTERVAL_MS, remaining), signal);
      }
    },
  };
  return service;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    }
    signal?.addEventListener("abort", done, { once: true });
  });
}
