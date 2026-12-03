/**
 * Teams domain model (draft v1).
 *
 * Everything here is plain data + pure helpers so the same shapes can later be
 * backed by a real service (Clerk Organizations for membership/invites, a
 * realtime store for chat) without touching the UI.
 */

export type TeamRole = "owner" | "admin" | "member";

/** What each member agreed to (or declined) when they joined. Per member, per team. */
export interface MemberConsent {
  /** @Sparky may queue threads that run on this member's machine. Off until opted in. */
  readonly allowSparkyThreads: boolean;
  /** Teammates may spend this member's own model subscription. Off until opted in. */
  readonly shareSubscription: boolean;
  /** This member may spend subscriptions other members shared with the team. */
  readonly useTeamSubscriptions: boolean;
  /** @Sparky builds a profile of how this member works. On by default, opt-out. */
  readonly learnProfile: boolean;
}

export const DEFAULT_CONSENT: MemberConsent = {
  allowSparkyThreads: false,
  shareSubscription: false,
  useTeamSubscriptions: true,
  learnProfile: true,
};

export interface TeamMember {
  readonly username: string;
  readonly role: TeamRole;
  readonly joinedAt: number;
  readonly consent: MemberConsent;
}

export type ChatAuthor =
  | { readonly kind: "member"; readonly username: string }
  | { readonly kind: "sparky" };

export interface ChatMessage {
  readonly id: string;
  readonly author: ChatAuthor;
  readonly text: string;
  readonly createdAt: number;
}

export type TeamThreadStatus = "queued" | "started" | "declined";

/** A thread @Sparky (or a member) asked to be run on specific members' machines. */
export interface TeamThread {
  readonly id: string;
  readonly title: string;
  readonly prompt: string;
  readonly createdBy: string;
  readonly createdAt: number;
  /** Per-assignee state. Only assignees who consented can be `queued`. */
  readonly assignees: Readonly<Record<string, TeamThreadStatus>>;
  /** Assignees skipped because they have not allowed @Sparky threads. */
  readonly skipped: ReadonlyArray<string>;
}

export interface TeamFeature {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly enabled: boolean;
  /** Built-ins have code behind them; custom features are instructions @Sparky follows. */
  readonly kind: "builtin" | "custom";
  /** Custom features only: the playbook text injected into @Sparky's system prompt. */
  readonly instructions?: string;
  readonly addedBy?: string;
}

export const BUILTIN_FEATURE_IDS = {
  threadDispatch: "thread-dispatch",
  learnProfiles: "learn-profiles",
  projectContext: "project-context",
  sharedSubscriptions: "shared-subscriptions",
} as const;

export function defaultFeatures(): TeamFeature[] {
  return [
    {
      id: BUILTIN_FEATURE_IDS.threadDispatch,
      name: "Thread dispatch",
      description:
        "@Sparky can create threads on teammates' machines (only for members who allowed it).",
      enabled: true,
      kind: "builtin",
    },
    {
      id: BUILTIN_FEATURE_IDS.learnProfiles,
      name: "Learn how the team works",
      description: "@Sparky remembers preferences and pain points so it stops repeating mistakes.",
      enabled: true,
      kind: "builtin",
    },
    {
      id: BUILTIN_FEATURE_IDS.projectContext,
      name: "Project memory",
      description: "Team GitHub repos are added to every member's Sparky memory.",
      enabled: true,
      kind: "builtin",
    },
    {
      id: BUILTIN_FEATURE_IDS.sharedSubscriptions,
      name: "Shared subscriptions",
      description: "Team usage can run on subscriptions members chose to share.",
      enabled: true,
      kind: "builtin",
    },
  ];
}

export type SubscriptionProvider = "ChatGPT" | "Claude" | "Gemini" | "Other";

export interface TeamSubscription {
  readonly id: string;
  readonly provider: SubscriptionProvider;
  readonly plan: string;
  /** The member whose account pays for / authenticates this subscription. */
  readonly ownerUsername: string;
  readonly enabled: boolean;
}

export interface TeamProject {
  readonly id: string;
  /** `owner/repo` on GitHub. */
  readonly repo: string;
  readonly addedBy: string;
  readonly addedAt: number;
}

/** One thing @Sparky learned about a member. Visible to, and deletable by, that member. */
export interface ProfileNote {
  readonly id: string;
  readonly username: string;
  readonly text: string;
  readonly learnedAt: number;
  readonly sourceMessageId: string | null;
}

export interface Team {
  readonly id: string;
  readonly name: string;
  readonly createdAt: number;
  /** Model @Sparky uses in team chat when nobody picks one. */
  readonly defaultModel: string;
  readonly members: ReadonlyArray<TeamMember>;
  readonly messages: ReadonlyArray<ChatMessage>;
  readonly threads: ReadonlyArray<TeamThread>;
  readonly features: ReadonlyArray<TeamFeature>;
  readonly subscriptions: ReadonlyArray<TeamSubscription>;
  readonly projects: ReadonlyArray<TeamProject>;
  readonly profileNotes: ReadonlyArray<ProfileNote>;
  /**
   * Team-wide. When on, members' learned notes are included in @Sparky replies,
   * including replies produced on another member's machine. Off by default.
   */
  readonly shareNotesWithReplies: boolean;
}

export type InviteStatus = "pending" | "accepted" | "declined";

export interface TeamInvite {
  readonly id: string;
  readonly teamId: string;
  readonly teamName: string;
  readonly fromUsername: string;
  /** Invites address a username, not an email. */
  readonly toUsername: string;
  readonly createdAt: number;
  readonly status: InviteStatus;
}

export const TEAM_MODEL_OPTIONS = [
  "claude-sonnet-5-5",
  "claude-opus-5-5",
  "gpt-5",
  "gemini-2.5-pro",
] as const;

const USERNAME_PATTERN = /^[a-z0-9][a-z0-9_-]{2,29}$/;

export function normalizeUsername(raw: string): string {
  return raw.trim().replace(/^@/, "").toLowerCase();
}

export function isValidUsername(raw: string): boolean {
  return USERNAME_PATTERN.test(normalizeUsername(raw));
}

export function newId(prefix: string): string {
  // 64 bits: ids are primary keys in the hosted database, so 32 bits is too collision-prone.
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replaceAll("-", "").slice(0, 16)
      : Math.random().toString(16).slice(2, 10) + Math.random().toString(16).slice(2, 10);
  return `${prefix}_${random}`;
}

export function findMember(team: Team, username: string): TeamMember | undefined {
  const normalized = normalizeUsername(username);
  return team.members.find((member) => member.username === normalized);
}

export function isFeatureEnabled(team: Team, featureId: string): boolean {
  return team.features.find((feature) => feature.id === featureId)?.enabled ?? false;
}

export function normalizeRepo(raw: string): string | null {
  const trimmed = raw
    .trim()
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/\/$/, "");
  return /^[\w.-]+\/[\w.-]+$/.test(trimmed) ? trimmed : null;
}

/**
 * Picks the subscription a member's turn should run on, honouring both sides
 * of consent: the owner must share it, and the requester must be willing to
 * use team subscriptions. A member always may use their own.
 */
export function pickSubscription(team: Team, requester: string): TeamSubscription | null {
  if (!isFeatureEnabled(team, BUILTIN_FEATURE_IDS.sharedSubscriptions)) return null;
  const requesterName = normalizeUsername(requester);
  const requesterMember = findMember(team, requesterName);
  const candidates = team.subscriptions.filter((subscription) => {
    if (!subscription.enabled) return false;
    if (subscription.ownerUsername === requesterName) return true;
    const owner = findMember(team, subscription.ownerUsername);
    return Boolean(
      owner?.consent.shareSubscription && requesterMember?.consent.useTeamSubscriptions,
    );
  });
  return candidates.find((c) => c.ownerUsername === requesterName) ?? candidates[0] ?? null;
}

export function createTeam(input: { name: string; ownerUsername: string; now?: number }): Team {
  const now = input.now ?? Date.now();
  const owner = normalizeUsername(input.ownerUsername);
  return {
    id: newId("team"),
    name: input.name.trim(),
    createdAt: now,
    defaultModel: TEAM_MODEL_OPTIONS[0],
    members: [{ username: owner, role: "owner", joinedAt: now, consent: { ...DEFAULT_CONSENT } }],
    messages: [
      {
        id: newId("msg"),
        author: { kind: "sparky" },
        text: `Welcome to **${input.name.trim()}**. Mention @Sparky to ask me anything, start threads, or change how I work for this team.`,
        createdAt: now,
      },
    ],
    threads: [],
    features: defaultFeatures(),
    subscriptions: [],
    projects: [],
    profileNotes: [],
    shareNotesWithReplies: false,
  };
}
