import type {
  MemberConsent,
  Team,
  TeamRole,
} from "@sparky/shared/teamsModel";

/** Expected, user-facing failure. `code` is stable; `message` is safe to show. */
export class TeamsError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message?: string) {
    super(message ?? code);
    this.name = "TeamsError";
    this.status = status;
    this.code = code;
  }
}

export interface TeamsActor {
  readonly userId: string;
  /** From the verified token, lowercase. */
  readonly username: string;
}

export interface TeamSnapshot extends Team {
  /** Last event sequence included in this snapshot; poll events with `after=seq`. */
  readonly seq: number;
  readonly you: string;
  readonly yourRole: TeamRole;
}

export interface TeamListing {
  readonly username: string;
  readonly teams: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly role: TeamRole;
    readonly memberCount: number;
  }>;
  readonly invites: ReadonlyArray<{
    readonly id: string;
    readonly teamId: string;
    readonly teamName: string;
    readonly fromUsername: string;
    readonly createdAt: number;
  }>;
  /** Resume point for `invitesChanged`. Read in the same snapshot as `invites`. */
  readonly inboxVersion: number;
}

export interface TeamEventView {
  readonly seq: number;
  readonly type: string;
  readonly actor: string | null;
  readonly payload: Record<string, unknown>;
  readonly createdAt: string;
}

export type ThreadStatusInput = "started" | "declined";

export interface SparkyRequestItem {
  readonly teamId: string;
  readonly requestId: string;
  readonly createdAt: number;
}

export interface PendingSparkyRequests {
  readonly requests: ReadonlyArray<SparkyRequestItem>;
}

/** Everything the requester's desktop needs to answer one @Sparky request. */
export interface ClaimedSparkyRequest {
  readonly systemPrompt: string;
  readonly prompt: string;
  readonly model: string;
}

/**
 * Everything the HTTP layer needs from the Teams backend. The Convex adapter
 * implements it; tests can implement it with a fake.
 */
export interface TeamsService {
  list(actor: TeamsActor): Promise<TeamListing>;
  snapshot(teamId: string, actor: TeamsActor): Promise<TeamSnapshot>;
  createTeam(actor: TeamsActor, name: string): Promise<TeamSnapshot>;
  deleteTeam(teamId: string, actor: TeamsActor): Promise<void>;
  leave(teamId: string, actor: TeamsActor): Promise<void>;
  invite(
    teamId: string,
    actor: TeamsActor,
    username: string,
  ): Promise<{ id: string; teamId: string; toUsername: string }>;
  respondToInvite(
    inviteId: string,
    actor: TeamsActor,
    accept: boolean,
    consent?: Partial<MemberConsent>,
  ): Promise<{ teamId: string; accepted: boolean }>;
  updateConsent(teamId: string, actor: TeamsActor, patch: Partial<MemberConsent>): Promise<void>;
  sendMessage(teamId: string, actor: TeamsActor, text: string): Promise<{ seq: number }>;
  setFeatureEnabled(teamId: string, actor: TeamsActor, featureId: string, enabled: boolean): Promise<void>;
  removeFeature(teamId: string, actor: TeamsActor, featureId: string): Promise<void>;
  setDefaultModel(teamId: string, actor: TeamsActor, model: string): Promise<void>;
  setShareNotesWithReplies(teamId: string, actor: TeamsActor, enabled: boolean): Promise<void>;
  addSubscription(
    teamId: string,
    actor: TeamsActor,
    input: { provider: string; plan: string },
  ): Promise<{ id: string }>;
  setSubscriptionEnabled(
    teamId: string,
    actor: TeamsActor,
    subscriptionId: string,
    enabled: boolean,
  ): Promise<void>;
  removeSubscription(teamId: string, actor: TeamsActor, subscriptionId: string): Promise<void>;
  addProject(teamId: string, actor: TeamsActor, repo: string): Promise<{ id: string; repo: string }>;
  removeProject(teamId: string, actor: TeamsActor, projectId: string): Promise<void>;
  /** `null` deletes every note the caller has. */
  deleteNote(teamId: string, actor: TeamsActor, noteId: string | null): Promise<void>;
  setThreadStatus(teamId: string, actor: TeamsActor, threadId: string, status: string): Promise<void>;
  /** Requests waiting on this user's machine (requester-only). */
  pendingSparkyRequests(actor: TeamsActor): Promise<PendingSparkyRequests>;
  claimSparkyRequest(teamId: string, actor: TeamsActor, requestId: string): Promise<ClaimedSparkyRequest>;
  completeSparkyRequest(
    teamId: string,
    actor: TeamsActor,
    requestId: string,
    outcome: { readonly text: string } | { readonly error: string },
  ): Promise<void>;
  events(
    teamId: string,
    actor: TeamsActor,
    after: number,
    waitMs: number,
    signal?: AbortSignal,
  ): Promise<{ events: TeamEventView[]; seq: number }>;
  /**
   * Waits until the caller's invites change after `after`, or until `waitMs`
   * passes. Returns the current version either way.
   */
  invitesChanged(
    actor: TeamsActor,
    after: number,
    waitMs: number,
    signal?: AbortSignal,
  ): Promise<{ version: number }>;
}
