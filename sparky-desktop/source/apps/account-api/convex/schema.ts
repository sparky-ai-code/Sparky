import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

const teamRole = v.union(v.literal("owner"), v.literal("admin"), v.literal("member"));
const threadStatus = v.union(v.literal("queued"), v.literal("started"), v.literal("declined"));

/**
 * Sparky account + Teams data. Only Convex stores state. The Cloudflare Worker
 * in `src/` is stateless and talks to these functions with a shared secret.
 */
export default defineSchema({
  // ---- accounts and usage -------------------------------------------------
  accounts: defineTable({
    userId: v.string(),
    displayName: v.union(v.string(), v.null()),
    avatarUrl: v.union(v.string(), v.null()),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_user", ["userId"]),

  accountStats: defineTable({
    userId: v.string(),
    totalTurns: v.number(),
    totalThreads: v.number(),
    totalInputTokens: v.number(),
    totalCachedInputTokens: v.number(),
    totalOutputTokens: v.number(),
    totalReasoningOutputTokens: v.number(),
    totalTokens: v.number(),
    totalToolUses: v.number(),
    totalCostUsd: v.number(),
    lastActiveAt: v.union(v.number(), v.null()),
  }).index("by_user", ["userId"]),

  accountDevices: defineTable({
    userId: v.string(),
    deviceId: v.string(),
    label: v.union(v.string(), v.null()),
    deviceType: v.string(),
    platform: v.union(v.string(), v.null()),
    osVersion: v.union(v.string(), v.null()),
    appVersion: v.union(v.string(), v.null()),
    browser: v.union(v.string(), v.null()),
    lastSeenAt: v.number(),
    revokedAt: v.union(v.number(), v.null()),
  })
    .index("by_device", ["deviceId"])
    .index("by_user", ["userId"]),

  accountSessions: defineTable({
    userId: v.string(),
    sessionId: v.string(),
    deviceId: v.union(v.string(), v.null()),
    issuedAt: v.union(v.number(), v.null()),
    expiresAt: v.union(v.number(), v.null()),
    lastSeenAt: v.number(),
    revokedAt: v.union(v.number(), v.null()),
  })
    .index("by_session", ["sessionId"])
    .index("by_user", ["userId"]),

  usageEvents: defineTable({
    userId: v.string(),
    eventId: v.string(),
    deviceId: v.union(v.string(), v.null()),
    environmentId: v.union(v.string(), v.null()),
    threadId: v.union(v.string(), v.null()),
    turnId: v.union(v.string(), v.null()),
    provider: v.string(),
    providerInstanceId: v.union(v.string(), v.null()),
    model: v.string(),
    inputTokens: v.number(),
    cachedInputTokens: v.number(),
    outputTokens: v.number(),
    reasoningOutputTokens: v.number(),
    totalTokens: v.number(),
    toolUses: v.number(),
    costUsd: v.union(v.number(), v.null()),
    occurredAt: v.number(),
  }).index("by_user_event", ["userId", "eventId"]),

  usageModels: defineTable({
    userId: v.string(),
    provider: v.string(),
    model: v.string(),
    turnCount: v.number(),
    totalTokens: v.number(),
    lastUsedAt: v.number(),
  }).index("by_user_model", ["userId", "provider", "model"]),

  /** Distinct threads per user, so `totalThreads` never double-counts. */
  usageThreads: defineTable({
    userId: v.string(),
    threadId: v.string(),
  }).index("by_user_thread", ["userId", "threadId"]),

  // ---- Teams --------------------------------------------------------------
  teamUsers: defineTable({
    userId: v.string(),
    username: v.string(),
  })
    .index("by_user", ["userId"])
    .index("by_username", ["username"]),

  teams: defineTable({
    name: v.string(),
    defaultModel: v.string(),
    createdBy: v.string(),
    createdAt: v.number(),
    /** Monotonic per-team event counter. Clients catch up with `seq > after`. */
    lastSeq: v.number(),
    /** Team-wide: include members' learned notes in @Sparky replies. Absent means off. */
    shareNotesWithReplies: v.optional(v.boolean()),
  }),

  teamMembers: defineTable({
    teamId: v.id("teams"),
    userId: v.string(),
    role: teamRole,
    joinedAt: v.number(),
    allowSparkyThreads: v.boolean(),
    shareSubscription: v.boolean(),
    useTeamSubscriptions: v.boolean(),
    learnProfile: v.boolean(),
  })
    .index("by_team", ["teamId"])
    .index("by_team_user", ["teamId", "userId"])
    .index("by_user", ["userId"]),

  teamInvites: defineTable({
    teamId: v.id("teams"),
    fromUserId: v.string(),
    toUsername: v.string(),
    status: v.union(v.literal("pending"), v.literal("accepted"), v.literal("declined")),
    createdAt: v.number(),
    respondedAt: v.union(v.number(), v.null()),
  })
    .index("by_team", ["teamId"])
    .index("by_username_status", ["toUsername", "status"]),

  /**
   * Per-username change counter for invites. Bumped when someone's invites are
   * sent or answered, so their open apps can long-poll it. Invitees are not
   * team members, so the team event log cannot carry this signal.
   */
  inboxes: defineTable({
    username: v.string(),
    version: v.number(),
  }).index("by_username", ["username"]),

  teamEvents: defineTable({
    teamId: v.id("teams"),
    seq: v.number(),
    type: v.string(),
    actorUserId: v.union(v.string(), v.null()),
    payload: v.any(),
    createdAt: v.number(),
  }).index("by_team_seq", ["teamId", "seq"]),

  teamFeatures: defineTable({
    teamId: v.id("teams"),
    featureId: v.string(),
    name: v.string(),
    description: v.string(),
    kind: v.union(v.literal("builtin"), v.literal("custom")),
    enabled: v.boolean(),
    instructions: v.union(v.string(), v.null()),
    addedBy: v.union(v.string(), v.null()),
  }).index("by_team", ["teamId"]),

  teamSubscriptions: defineTable({
    teamId: v.id("teams"),
    ownerUserId: v.string(),
    provider: v.string(),
    plan: v.string(),
    enabled: v.boolean(),
  }).index("by_team", ["teamId"]),

  teamProjects: defineTable({
    teamId: v.id("teams"),
    repo: v.string(),
    addedBy: v.string(),
    addedAt: v.number(),
  }).index("by_team", ["teamId"]),

  teamNotes: defineTable({
    teamId: v.id("teams"),
    userId: v.string(),
    text: v.string(),
    learnedAt: v.number(),
    sourceMessageId: v.union(v.string(), v.null()),
  }).index("by_team", ["teamId"]),

  teamThreads: defineTable({
    teamId: v.id("teams"),
    title: v.string(),
    prompt: v.string(),
    createdBy: v.string(),
    createdAt: v.number(),
    /** User ids that were asked for but had not allowed dispatch. */
    skipped: v.array(v.string()),
  }).index("by_team", ["teamId"]),

  teamAssignees: defineTable({
    threadId: v.id("teamThreads"),
    teamId: v.id("teams"),
    userId: v.string(),
    status: threadStatus,
  })
    .index("by_thread", ["threadId"])
    .index("by_team", ["teamId"]),

  /**
   * A team @Sparky request, answered on the requester's own machine with the
   * requester's own provider login. Only the requester can read the prompt
   * (through `claimSparkyRequest`) or complete it. Nothing here holds a model credential.
   */
  teamSparkyRequests: defineTable({
    teamId: v.id("teams"),
    requestedBy: v.string(),
    status: v.union(
      v.literal("queued"),
      v.literal("running"),
      v.literal("done"),
      v.literal("failed"),
    ),
    systemPrompt: v.string(),
    prompt: v.string(),
    model: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_team", ["teamId"])
    .index("by_requester_status", ["requestedBy", "status"]),

  /** Sliding one-minute message window per (team, user). */
  rateWindows: defineTable({
    key: v.string(),
    times: v.array(v.number()),
  }).index("by_key", ["key"]),
});
