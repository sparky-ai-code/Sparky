import { v } from "convex/values";
import { mutation } from "./_generated/server.js";
import type { Doc } from "./_generated/dataModel.js";
import { assertWorker, attempt, Failure, iso, type Reader, type Writer } from "./lib.js";

const nullableText = v.optional(v.union(v.string(), v.null()));

const sessionArgs = {
  sessionId: v.optional(v.string()),
  /** Epoch milliseconds from the verified token. */
  issuedAt: v.optional(v.union(v.number(), v.null())),
  expiresAt: v.optional(v.union(v.number(), v.null())),
};

function emptyStats() {
  return {
    totalTurns: 0,
    totalThreads: 0,
    totalInputTokens: 0,
    totalCachedInputTokens: 0,
    totalOutputTokens: 0,
    totalReasoningOutputTokens: 0,
    totalTokens: 0,
    totalToolUses: 0,
    totalCostUsd: 0,
    lastActiveAt: null,
  };
}

async function ensureAccount(ctx: Writer, userId: string): Promise<void> {
  const now = Date.now();
  const profile = await ctx.db.query("accounts").withIndex("by_user", (q) => q.eq("userId", userId)).unique();
  if (!profile) {
    await ctx.db.insert("accounts", { userId, displayName: null, avatarUrl: null, createdAt: now, updatedAt: now });
  }
  const stats = await ctx.db.query("accountStats").withIndex("by_user", (q) => q.eq("userId", userId)).unique();
  if (!stats) await ctx.db.insert("accountStats", { userId, ...emptyStats() });
}

async function touchSession(
  ctx: Writer,
  userId: string,
  input: { sessionId?: string; issuedAt?: number | null; expiresAt?: number | null },
): Promise<void> {
  if (!input.sessionId) return;
  const now = Date.now();
  const row = await ctx.db
    .query("accountSessions")
    .withIndex("by_session", (q) => q.eq("sessionId", input.sessionId!))
    .unique();
  if (!row) {
    await ctx.db.insert("accountSessions", {
      userId,
      sessionId: input.sessionId,
      deviceId: null,
      issuedAt: input.issuedAt ?? null,
      expiresAt: input.expiresAt ?? null,
      lastSeenAt: now,
      revokedAt: null,
    });
    return;
  }
  await ctx.db.patch(row._id, {
    userId,
    issuedAt: input.issuedAt ?? row.issuedAt,
    expiresAt: input.expiresAt ?? row.expiresAt,
    lastSeenAt: now,
    revokedAt: null,
  });
}

async function snapshotOf(ctx: Reader, userId: string) {
  const profile = await ctx.db.query("accounts").withIndex("by_user", (q) => q.eq("userId", userId)).unique();
  const stats = await ctx.db.query("accountStats").withIndex("by_user", (q) => q.eq("userId", userId)).unique();
  if (!profile || !stats) throw new Failure(500, "account_uninitialized", "Account profile initialization failed.");
  const devices = await ctx.db.query("accountDevices").withIndex("by_user", (q) => q.eq("userId", userId)).collect();
  const sessions = await ctx.db.query("accountSessions").withIndex("by_user", (q) => q.eq("userId", userId)).collect();
  const models = await ctx.db.query("usageModels").withIndex("by_user_model", (q) => q.eq("userId", userId)).collect();
  const top = [...models].sort(
    (a, b) => b.turnCount - a.turnCount || b.totalTokens - a.totalTokens || b.lastUsedAt - a.lastUsedAt,
  )[0];
  return {
    profile: {
      userId,
      displayName: profile.displayName,
      avatarUrl: profile.avatarUrl,
      createdAt: iso(profile.createdAt),
      updatedAt: iso(profile.updatedAt),
    },
    stats: {
      totalTurns: stats.totalTurns,
      totalThreads: stats.totalThreads,
      totalInputTokens: stats.totalInputTokens,
      totalCachedInputTokens: stats.totalCachedInputTokens,
      totalOutputTokens: stats.totalOutputTokens,
      totalReasoningOutputTokens: stats.totalReasoningOutputTokens,
      totalTokens: stats.totalTokens,
      totalToolUses: stats.totalToolUses,
      // Matches the numeric(20,8) text the API has always returned.
      totalCostUsd: stats.totalCostUsd.toFixed(8),
      mostUsedProvider: top?.provider ?? null,
      mostUsedModel: top?.model ?? null,
      lastActiveAt: iso(stats.lastActiveAt),
    },
    devices: [...devices]
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
      .map((d: Doc<"accountDevices">) => ({
        deviceId: d.deviceId,
        label: d.label,
        deviceType: d.deviceType,
        platform: d.platform,
        osVersion: d.osVersion,
        appVersion: d.appVersion,
        browser: d.browser,
        lastSeenAt: iso(d.lastSeenAt),
        revokedAt: iso(d.revokedAt),
      })),
    sessions: [...sessions]
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
      .map((s) => ({
        sessionId: s.sessionId,
        deviceId: s.deviceId,
        issuedAt: iso(s.issuedAt),
        expiresAt: iso(s.expiresAt),
        lastSeenAt: iso(s.lastSeenAt),
        revokedAt: iso(s.revokedAt),
      })),
  };
}

/** Returns the account, recording the calling session as seen. */
export const snapshot = mutation({
  args: { workerSecret: v.string(), userId: v.string(), ...sessionArgs },
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => {
      await ensureAccount(ctx, args.userId);
      await touchSession(ctx, args.userId, args);
      return snapshotOf(ctx, args.userId);
    });
  },
});

export const updateProfile = mutation({
  args: {
    workerSecret: v.string(),
    userId: v.string(),
    displayName: nullableText,
    avatarUrl: nullableText,
  },
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => {
      await ensureAccount(ctx, args.userId);
      const profile = await ctx.db.query("accounts").withIndex("by_user", (q) => q.eq("userId", args.userId)).unique();
      if (!profile) throw new Failure(500, "account_uninitialized", "Account profile initialization failed.");
      // Null or omitted keeps the stored value, same as the previous COALESCE update.
      await ctx.db.patch(profile._id, {
        displayName: args.displayName ?? profile.displayName,
        avatarUrl: args.avatarUrl ?? profile.avatarUrl,
        updatedAt: Date.now(),
      });
      return snapshotOf(ctx, args.userId);
    });
  },
});

export const upsertDevice = mutation({
  args: {
    workerSecret: v.string(),
    userId: v.string(),
    deviceId: v.string(),
    label: v.optional(v.string()),
    deviceType: v.optional(v.string()),
    platform: v.optional(v.string()),
    osVersion: v.optional(v.string()),
    appVersion: v.optional(v.string()),
    browser: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => {
      await ensureAccount(ctx, args.userId);
      const now = Date.now();
      const existing = await ctx.db
        .query("accountDevices")
        .withIndex("by_device", (q) => q.eq("deviceId", args.deviceId))
        .unique();
      // Mirrors the previous upsert: optional fields keep their old value when omitted.
      const fields = {
        userId: args.userId,
        label: args.label ?? existing?.label ?? null,
        deviceType: args.deviceType ?? "unknown",
        platform: args.platform ?? existing?.platform ?? null,
        osVersion: args.osVersion ?? existing?.osVersion ?? null,
        appVersion: args.appVersion ?? existing?.appVersion ?? null,
        browser: args.browser ?? existing?.browser ?? null,
        lastSeenAt: now,
        revokedAt: null,
      };
      if (existing) await ctx.db.patch(existing._id, fields);
      else await ctx.db.insert("accountDevices", { deviceId: args.deviceId, ...fields });
      return snapshotOf(ctx, args.userId);
    });
  },
});

export const recordUsageEvent = mutation({
  args: {
    workerSecret: v.string(),
    userId: v.string(),
    eventId: v.string(),
    model: v.string(),
    occurredAt: v.number(),
    provider: v.optional(v.string()),
    deviceId: v.optional(v.string()),
    environmentId: v.optional(v.string()),
    threadId: v.optional(v.string()),
    turnId: v.optional(v.string()),
    providerInstanceId: v.optional(v.string()),
    inputTokens: v.optional(v.number()),
    cachedInputTokens: v.optional(v.number()),
    outputTokens: v.optional(v.number()),
    reasoningOutputTokens: v.optional(v.number()),
    totalTokens: v.optional(v.number()),
    toolUses: v.optional(v.number()),
    costUsd: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => {
      const eventId = args.eventId.trim();
      const model = args.model.trim();
      if (!eventId || !model) throw new Failure(400, "invalid_usage", "Usage event ID and model are required.");
      await ensureAccount(ctx, args.userId);

      const duplicate = await ctx.db
        .query("usageEvents")
        .withIndex("by_user_event", (q) => q.eq("userId", args.userId).eq("eventId", eventId))
        .unique();
      if (duplicate) return { accepted: false };

      const provider = args.provider?.trim() || "unknown";
      const count = (value: number | undefined) =>
        value === undefined || !Number.isFinite(value) ? 0 : Math.max(0, Math.floor(value));
      const values = {
        inputTokens: count(args.inputTokens),
        cachedInputTokens: count(args.cachedInputTokens),
        outputTokens: count(args.outputTokens),
        reasoningOutputTokens: count(args.reasoningOutputTokens),
        totalTokens: count(args.totalTokens),
        toolUses: count(args.toolUses),
        costUsd: args.costUsd === undefined ? null : Math.max(0, args.costUsd),
      };
      const occurredAt = args.occurredAt;

      await ctx.db.insert("usageEvents", {
        userId: args.userId,
        eventId,
        deviceId: args.deviceId ?? null,
        environmentId: args.environmentId ?? null,
        threadId: args.threadId ?? null,
        turnId: args.turnId ?? null,
        provider,
        providerInstanceId: args.providerInstanceId ?? null,
        model,
        occurredAt,
        ...values,
      });

      const stats = await ctx.db
        .query("accountStats")
        .withIndex("by_user", (q) => q.eq("userId", args.userId))
        .unique();
      if (!stats) throw new Failure(500, "account_uninitialized", "Account profile initialization failed.");
      let totalThreads = stats.totalThreads;
      if (args.threadId) {
        const seen = await ctx.db
          .query("usageThreads")
          .withIndex("by_user_thread", (q) => q.eq("userId", args.userId).eq("threadId", args.threadId!))
          .unique();
        if (!seen) {
          await ctx.db.insert("usageThreads", { userId: args.userId, threadId: args.threadId });
          totalThreads += 1;
        }
      }
      await ctx.db.patch(stats._id, {
        totalTurns: stats.totalTurns + 1,
        totalThreads,
        totalInputTokens: stats.totalInputTokens + values.inputTokens,
        totalCachedInputTokens: stats.totalCachedInputTokens + values.cachedInputTokens,
        totalOutputTokens: stats.totalOutputTokens + values.outputTokens,
        totalReasoningOutputTokens: stats.totalReasoningOutputTokens + values.reasoningOutputTokens,
        totalTokens: stats.totalTokens + values.totalTokens,
        totalToolUses: stats.totalToolUses + values.toolUses,
        totalCostUsd: stats.totalCostUsd + (values.costUsd ?? 0),
        lastActiveAt: Math.max(stats.lastActiveAt ?? occurredAt, occurredAt),
      });

      const model_ = await ctx.db
        .query("usageModels")
        .withIndex("by_user_model", (q) => q.eq("userId", args.userId).eq("provider", provider).eq("model", model))
        .unique();
      if (model_) {
        await ctx.db.patch(model_._id, {
          turnCount: model_.turnCount + 1,
          totalTokens: model_.totalTokens + values.totalTokens,
          lastUsedAt: Math.max(model_.lastUsedAt, occurredAt),
        });
      } else {
        await ctx.db.insert("usageModels", {
          userId: args.userId,
          provider,
          model,
          turnCount: 1,
          totalTokens: values.totalTokens,
          lastUsedAt: occurredAt,
        });
      }
      return { accepted: true };
    });
  },
});

