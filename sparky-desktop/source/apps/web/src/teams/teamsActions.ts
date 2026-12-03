import type { MemberConsent, SubscriptionProvider, TeamThreadStatus } from "./teamsModel";

export type ActionResult<T = void> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly message: string };

export const okResult = <T>(value: T): ActionResult<T> => ({ ok: true, value });
export const failResult = (message: string): ActionResult<never> => ({ ok: false, message });

/**
 * What the UI can ask for. Both backends (local dev store, hosted API)
 * implement this. `username` arguments exist for the local store; the hosted
 * backend ignores them because the server derives identity from the token.
 */
export interface TeamsActions {
  createTeam: (name: string, ownerUsername: string) => Promise<ActionResult<{ id: string }>>;
  deleteTeam: (teamId: string) => Promise<ActionResult>;
  leaveTeam: (teamId: string, username: string) => Promise<ActionResult>;
  invite: (
    teamId: string,
    from: string,
    toUsername: string,
  ) => Promise<ActionResult<{ id: string }>>;
  respondToInvite: (
    inviteId: string,
    accept: boolean,
    consent?: MemberConsent,
  ) => Promise<ActionResult>;
  updateConsent: (
    teamId: string,
    username: string,
    patch: Partial<MemberConsent>,
  ) => Promise<ActionResult>;
  sendMessage: (teamId: string, author: string, text: string) => Promise<ActionResult>;
  setFeatureEnabled: (teamId: string, featureId: string, enabled: boolean) => Promise<ActionResult>;
  removeFeature: (teamId: string, featureId: string) => Promise<ActionResult>;
  setDefaultModel: (teamId: string, model: string) => Promise<ActionResult>;
  setShareNotesWithReplies: (teamId: string, enabled: boolean) => Promise<ActionResult>;
  addSubscription: (
    teamId: string,
    input: { provider: SubscriptionProvider; plan: string; ownerUsername: string },
  ) => Promise<ActionResult>;
  setSubscriptionEnabled: (
    teamId: string,
    subscriptionId: string,
    enabled: boolean,
  ) => Promise<ActionResult>;
  removeSubscription: (teamId: string, subscriptionId: string) => Promise<ActionResult>;
  addProject: (
    teamId: string,
    repo: string,
    addedBy: string,
  ) => Promise<ActionResult<{ repo: string }>>;
  removeProject: (teamId: string, projectId: string) => Promise<ActionResult>;
  deleteProfileNote: (teamId: string, noteId: string) => Promise<ActionResult>;
  clearProfileNotes: (teamId: string, username: string) => Promise<ActionResult>;
  setThreadStatus: (
    teamId: string,
    threadId: string,
    username: string,
    status: TeamThreadStatus,
  ) => Promise<ActionResult>;
}
