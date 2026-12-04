import { v } from "convex/values";
import { mutation, query } from "./_generated/server.js";
import type { Doc, Id } from "./_generated/dataModel.js";
import { learnFromMessage, mentionsSparky, runSparky, stripSparkyMention } from "@sparky/shared/sparkyAgent";
import {
  DEFAULT_CONSENT,
  TEAM_MODEL_OPTIONS,
  createTeam as buildTeam,
  isValidUsername,
  newId,
  normalizeRepo,
  normalizeUsername,
  type ChatMessage,
  type MemberConsent,
  type Team,
  type TeamRole,
} from "@sparky/shared/teamsModel";
import {
  actorArgs,
  assertWorker,
  attempt,
  Failure,
  iso,
  type Reader,
  type Writer,
} from "./lib.js";

// Limits mirror the values the desktop app shows. Keep them in one place.
const LIMITS = {
  teamsOwnedPerUser: 20,
  membersPerTeam: 50,
  pendingInvitesPerTeam: 50,
  messageChars: 4_000,
  messagesPerMinute: 30,
  snapshotMessages: 200,
  eventsPerPoll: 200,
} as const;

const consentFields = {
  allowSparkyThreads: v.optional(v.boolean()),
  shareSubscription: v.optional(v.boolean()),
  useTeamSubscriptions: v.optional(v.boolean()),
  learnProfile: v.optional(v.boolean()),
};

const threadStatus = v.union(v.literal("started"), v.literal("declined"));

type Actor = { readonly userId: string; readonly username: string };

// ---- identity -------------------------------------------------------------

async function userById(ctx: Reader, userId: string): Promise<Doc<"teamUsers"> | null> {
  return ctx.db.query("teamUsers").withIndex("by_user", (q) => q.eq("userId", userId)).unique();
}

async function ensureUser(ctx: Writer, actor: Actor): Promise<void> {
  const existing = await userById(ctx, actor.userId);
  if (existing?.username === actor.username) return;
  // A username that moved to a new account frees the old mapping.
  const holders = await ctx.db
    .query("teamUsers")
    .withIndex("by_username", (q) => q.eq("username", actor.username))
    .collect();
  for (const holder of holders) {
    if (holder.userId !== actor.userId) await ctx.db.delete(holder._id);
  }
  if (existing) await ctx.db.patch(existing._id, { username: actor.username });
  else await ctx.db.insert("teamUsers", { userId: actor.userId, username: actor.username });
}

// ---- lookups ---------------------------------------------------------------

async function teamOrFail(ctx: Reader, teamId: string): Promise<Doc<"teams">> {
  const id = ctx.db.normalizeId("teams", teamId);
  const team = id ? await ctx.db.get(id) : null;
  if (!team) throw new Failure(404, "team_not_found", "Team not found.");
  return team;
}

async function membershipOf(ctx: Reader, teamId: Id<"teams">, userId: string) {
  return ctx.db
    .query("teamMembers")
    .withIndex("by_team_user", (q) => q.eq("teamId", teamId).eq("userId", userId))
    .unique();
}

async function requireMember(ctx: Reader, teamId: Id<"teams">, userId: string) {
  const member = await membershipOf(ctx, teamId, userId);
  if (!member) throw new Failure(404, "team_not_found", "Team not found.");
  return member;
}

async function requireAdmin(ctx: Reader, teamId: Id<"teams">, userId: string) {
  const member = await requireMember(ctx, teamId, userId);
  if (member.role !== "owner" && member.role !== "admin") {
    throw new Failure(403, "admin_required", "Only team owners and admins can do that.");
  }
  return member;
}

async function usernamesFor(ctx: Reader, userIds: ReadonlySet<string>): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  for (const userId of userIds) {
    const row = await userById(ctx, userId);
    if (row) names.set(userId, row.username);
  }
  return names;
}

// ---- events ----------------------------------------------------------------

async function appendEvent(
  ctx: Writer,
  teamId: Id<"teams">,
  type: string,
  actorUserId: string | null,
  payload: Record<string, unknown>,
): Promise<number> {
  const team = await ctx.db.get(teamId);
  if (!team) throw new Failure(404, "team_not_found", "Team not found.");
  const seq = team.lastSeq + 1;
  await ctx.db.patch(teamId, { lastSeq: seq });
  await ctx.db.insert("teamEvents", {
    teamId,
    seq,
    type,
    actorUserId,
    payload,
    createdAt: Date.now(),
  });
  return seq;
}

const changed = (ctx: Writer, teamId: Id<"teams">, actor: Actor, scope: string) =>
  appendEvent(ctx, teamId, "state.changed", actor.userId, { scope });

// ---- inbox -----------------------------------------------------------------

// Invitees are addressed by username and usually aren't team members yet, so
// their change signal lives under the username, not under a team.

async function inboxRow(ctx: Reader, username: string) {
  return ctx.db
    .query("inboxes")
    .withIndex("by_username", (q) => q.eq("username", username))
    .unique();
}

async function inboxVersionOf(ctx: Reader, username: string): Promise<number> {
  return (await inboxRow(ctx, username))?.version ?? 0;
}

async function bumpInbox(ctx: Writer, username: string): Promise<void> {
  const row = await inboxRow(ctx, username);
  if (row) await ctx.db.patch(row._id, { version: row.version + 1 });
  else await ctx.db.insert("inboxes", { username, version: 1 });
}

// ---- reads -----------------------------------------------------------------

/** The full team as the shared `Team` model, with usernames instead of user ids. */
async function loadTeam(ctx: Reader, team: Doc<"teams">) {
  const teamId = team._id;
  const [members, features, subscriptions, projects, notes, threads, recentEvents] =
    await Promise.all([
      ctx.db.query("teamMembers").withIndex("by_team", (q) => q.eq("teamId", teamId)).collect(),
      ctx.db.query("teamFeatures").withIndex("by_team", (q) => q.eq("teamId", teamId)).collect(),
      ctx.db.query("teamSubscriptions").withIndex("by_team", (q) => q.eq("teamId", teamId)).collect(),
      ctx.db.query("teamProjects").withIndex("by_team", (q) => q.eq("teamId", teamId)).collect(),
      ctx.db.query("teamNotes").withIndex("by_team", (q) => q.eq("teamId", teamId)).collect(),
      ctx.db.query("teamThreads").withIndex("by_team", (q) => q.eq("teamId", teamId)).collect(),
      ctx.db
        .query("teamEvents")
        .withIndex("by_team_seq", (q) => q.eq("teamId", teamId))
        .order("desc")
        .filter((q) => q.eq(q.field("type"), "message.created"))
        .take(LIMITS.snapshotMessages),
    ]);
  const assignees = (
    await Promise.all(
      threads.map((thread) =>
        ctx.db.query("teamAssignees").withIndex("by_thread", (q) => q.eq("threadId", thread._id)).collect(),
      ),
    )
  ).flat();

  const messages = [...recentEvents].reverse();
  const userIds = new Set<string>();
  for (const m of members) userIds.add(m.userId);
  for (const t of threads) {
    userIds.add(t.createdBy);
    for (const s of t.skipped) userIds.add(s);
  }
  for (const a of assignees) userIds.add(a.userId);
  for (const n of notes) userIds.add(n.userId);
  for (const s of subscriptions) userIds.add(s.ownerUserId);
  for (const p of projects) userIds.add(p.addedBy);
  for (const f of features) if (f.addedBy) userIds.add(f.addedBy);
  for (const e of messages) {
    const author = (e.payload as { author?: { kind?: string; userId?: string } }).author;
    if (author?.kind === "member" && author.userId) userIds.add(author.userId);
  }
  const names = await usernamesFor(ctx, userIds);
  const nameOf = (userId: string) => names.get(userId) ?? "unknown";
  const userIdByName = new Map<string, string>();
  for (const m of members) userIdByName.set(nameOf(m.userId), m.userId);

  const assigneesByThread = new Map<string, Record<string, "queued" | "started" | "declined">>();
  for (const a of assignees) {
    const key = a.threadId;
    const record = assigneesByThread.get(key) ?? {};
    record[nameOf(a.userId)] = a.status;
    assigneesByThread.set(key, record);
  }

  const shared: Team = {
    id: teamId,
    name: team.name,
    createdAt: team.createdAt,
    defaultModel: team.defaultModel,
    members: [...members]
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .map((m) => ({
        username: nameOf(m.userId),
        role: m.role,
        joinedAt: m.joinedAt,
        consent: {
          allowSparkyThreads: m.allowSparkyThreads,
          shareSubscription: m.shareSubscription,
          useTeamSubscriptions: m.useTeamSubscriptions,
          learnProfile: m.learnProfile,
        },
      })),
    messages: messages.map((e): ChatMessage => {
      const payload = e.payload as {
        id?: string;
        text?: string;
        author?: { kind?: string; userId?: string };
      };
      return {
        id: payload.id ?? `evt_${e.seq}`,
        author:
          payload.author?.kind === "member" && payload.author.userId
            ? { kind: "member", username: nameOf(payload.author.userId) }
            : { kind: "sparky" },
        text: payload.text ?? "",
        createdAt: e.createdAt,
      };
    }),
    threads: [...threads]
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((t) => ({
        id: t._id,
        title: t.title,
        prompt: t.prompt,
        createdBy: nameOf(t.createdBy),
        createdAt: t.createdAt,
        assignees: assigneesByThread.get(t._id) ?? {},
        skipped: t.skipped.map(nameOf),
      })),
    features: features.map((f) => ({
      id: f.featureId,
      name: f.name,
      description: f.description,
      enabled: f.enabled,
      kind: f.kind,
      ...(f.instructions !== null ? { instructions: f.instructions } : {}),
      ...(f.addedBy !== null ? { addedBy: nameOf(f.addedBy) } : {}),
    })),
    subscriptions: subscriptions.map((s) => ({
      id: s._id,
      provider: s.provider as Team["subscriptions"][number]["provider"],
      plan: s.plan,
      ownerUsername: nameOf(s.ownerUserId),
      enabled: s.enabled,
    })),
    projects: projects.map((p) => ({
      id: p._id,
      repo: p.repo,
      addedBy: nameOf(p.addedBy),
      addedAt: p.addedAt,
    })),
    profileNotes: notes.map((n) => ({
      id: n._id,
      username: nameOf(n.userId),
      text: n.text,
      learnedAt: n.learnedAt,
      sourceMessageId: n.sourceMessageId,
    })),
    shareNotesWithReplies: team.shareNotesWithReplies ?? false,
  };
  return { team: shared, seq: team.lastSeq, userIdByName, memberRows: members, featureRows: features };
}

async function snapshotFor(ctx: Reader, team: Doc<"teams">, actor: Actor) {
  const me = await requireMember(ctx, team._id, actor.userId);
  const loaded = await loadTeam(ctx, team);
  return {
    ...loaded.team,
    // Learned notes are private to the member they describe.
    profileNotes: loaded.team.profileNotes.filter((n) => n.username === actor.username),
    seq: loaded.seq,
    you: actor.username,
    yourRole: me.role,
  };
}

export const list = query({
  args: actorArgs,
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => {
      const memberships = await ctx.db
        .query("teamMembers")
        .withIndex("by_user", (q) => q.eq("userId", args.userId))
        .collect();
      const teams = [];
      for (const membership of memberships) {
        const team = await ctx.db.get(membership.teamId);
        if (!team) continue;
        const count = (
          await ctx.db.query("teamMembers").withIndex("by_team", (q) => q.eq("teamId", team._id)).collect()
        ).length;
        teams.push({ id: team._id, name: team.name, role: membership.role, memberCount: count, createdAt: team.createdAt });
      }
      teams.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
      const invites = await ctx.db
        .query("teamInvites")
        .withIndex("by_username_status", (q) => q.eq("toUsername", args.username).eq("status", "pending"))
        .collect();
      const pending = [];
      for (const invite of invites) {
        const team = await ctx.db.get(invite.teamId);
        if (!team) continue;
        const from = await userById(ctx, invite.fromUserId);
        pending.push({
          id: invite._id,
          teamId: team._id,
          teamName: team.name,
          fromUsername: from?.username ?? "unknown",
          createdAt: invite.createdAt,
        });
      }
      return {
        username: args.username,
        teams: teams.map(({ createdAt: _createdAt, ...rest }) => rest),
        invites: pending,
        // Read in the same snapshot as the invites, so resuming from it cannot skip one.
        inboxVersion: await inboxVersionOf(ctx, args.username),
      };
    });
  },
});

/** Current invite version for the caller. The Worker long-polls this and re-reads `list` on change. */
export const inboxVersion = query({
  args: actorArgs,
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => ({ version: await inboxVersionOf(ctx, args.username) }));
  },
});

export const snapshot = query({
  args: { ...actorArgs, teamId: v.string() },
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => {
      const team = await teamOrFail(ctx, args.teamId);
      return snapshotFor(ctx, team, args);
    });
  },
});

export const events = query({
  args: { ...actorArgs, teamId: v.string(), after: v.number() },
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => {
      const team = await teamOrFail(ctx, args.teamId);
      await requireMember(ctx, team._id, args.userId);
      const rows = await ctx.db
        .query("teamEvents")
        .withIndex("by_team_seq", (q) => q.eq("teamId", team._id).gt("seq", args.after))
        .order("asc")
        .take(LIMITS.eventsPerPoll);
      const actorIds = new Set<string>();
      for (const row of rows) {
        if (row.actorUserId) actorIds.add(row.actorUserId);
        const author = (row.payload as { author?: { userId?: string } }).author;
        if (author?.userId) actorIds.add(author.userId);
      }
      const names = await usernamesFor(ctx, actorIds);
      const events = rows.map((row) => {
        const payload = { ...(row.payload as Record<string, unknown>) };
        const author = payload["author"] as { kind?: string; userId?: string } | undefined;
        if (author?.kind === "member" && author.userId) {
          payload["author"] = { kind: "member", username: names.get(author.userId) ?? "unknown" };
        }
        return {
          seq: row.seq,
          type: row.type,
          actor: row.actorUserId ? (names.get(row.actorUserId) ?? "unknown") : null,
          payload,
          createdAt: iso(row.createdAt) ?? new Date(0).toISOString(),
        };
      });
      return { events, seq: events.at(-1)?.seq ?? args.after };
    });
  },
});

// ---- writes: teams and membership -------------------------------------------

export const createTeam = mutation({
  args: { ...actorArgs, name: v.string() },
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => {
      const name = args.name.trim();
      if (name.length < 1 || name.length > 80) {
        throw new Failure(400, "invalid_name", "Team name must be 1–80 characters.");
      }
      const actor = args;
      await ensureUser(ctx, actor);
      const owned = (
        await ctx.db.query("teamMembers").withIndex("by_user", (q) => q.eq("userId", actor.userId)).collect()
      ).filter((m) => m.role === "owner").length;
      if (owned >= LIMITS.teamsOwnedPerUser) {
        throw new Failure(409, "team_limit", "You own the maximum number of teams.");
      }
      const draft = buildTeam({ name, ownerUsername: actor.username });
      const teamId = await ctx.db.insert("teams", {
        name,
        defaultModel: TEAM_MODEL_OPTIONS[0],
        createdBy: actor.userId,
        createdAt: draft.createdAt,
        lastSeq: 0,
        shareNotesWithReplies: false,
      });
      await ctx.db.insert("teamMembers", {
        teamId,
        userId: actor.userId,
        role: "owner",
        joinedAt: draft.createdAt,
        ...consentRow(DEFAULT_CONSENT),
      });
      for (const feature of draft.features) {
        await ctx.db.insert("teamFeatures", {
          teamId,
          featureId: feature.id,
          name: feature.name,
          description: feature.description,
          kind: "builtin",
          enabled: feature.enabled,
          instructions: null,
          addedBy: null,
        });
      }
      for (const message of draft.messages) {
        await appendEvent(ctx, teamId, "message.created", null, {
          id: message.id,
          author: { kind: "sparky" },
          text: message.text,
        });
      }
      return snapshotFor(ctx, await teamOrFail(ctx, teamId), actor);
    });
  },
});

export const deleteTeam = mutation({
  args: { ...actorArgs, teamId: v.string() },
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => {
      const team = await teamOrFail(ctx, args.teamId);
      const me = await requireMember(ctx, team._id, args.userId);
      if (me.role !== "owner") throw new Failure(403, "owner_required", "Only the owner can delete a team.");
      await deleteTeamCascade(ctx, team._id);
      return { deleted: true };
    });
  },
});

export const leave = mutation({
  args: { ...actorArgs, teamId: v.string() },
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => {
      const team = await teamOrFail(ctx, args.teamId);
      const me = await requireMember(ctx, team._id, args.userId);
      const members = await ctx.db
        .query("teamMembers")
        .withIndex("by_team", (q) => q.eq("teamId", team._id))
        .collect();
      if (me.role === "owner" && members.length > 1) {
        throw new Failure(409, "owner_cannot_leave", "Delete the team or hand over ownership before leaving.");
      }
      if (members.length <= 1) {
        await deleteTeamCascade(ctx, team._id);
        return { left: true };
      }
      await removeMemberData(ctx, team._id, args.userId);
      await ctx.db.delete(me._id);
      await changed(ctx, team._id, args, "members");
      return { left: true };
    });
  },
});

export const invite = mutation({
  args: { ...actorArgs, teamId: v.string(), toUsername: v.string() },
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => {
      const team = await teamOrFail(ctx, args.teamId);
      await requireAdmin(ctx, team._id, args.userId);
      const to = normalizeUsername(args.toUsername);
      if (!isValidUsername(to)) {
        throw new Failure(400, "invalid_username", "Usernames are 3–30 characters: letters, numbers, - or _.");
      }
      if (to === args.username) throw new Failure(400, "invalid_username", "You are already on this team.");
      const target = await ctx.db
        .query("teamUsers")
        .withIndex("by_username", (q) => q.eq("username", to))
        .first();
      if (target && (await membershipOf(ctx, team._id, target.userId))) {
        throw new Failure(409, "already_member", "That user is already on the team.");
      }
      const pending = await ctx.db
        .query("teamInvites")
        .withIndex("by_team", (q) => q.eq("teamId", team._id))
        .collect();
      const open = pending.filter((invite) => invite.status === "pending");
      if (open.some((invite) => invite.toUsername === to)) {
        throw new Failure(409, "already_invited", "That user already has a pending invite.");
      }
      if (open.length >= LIMITS.pendingInvitesPerTeam) {
        throw new Failure(409, "invite_limit", "Too many pending invites.");
      }
      const id = await ctx.db.insert("teamInvites", {
        teamId: team._id,
        fromUserId: args.userId,
        toUsername: to,
        status: "pending",
        createdAt: Date.now(),
        respondedAt: null,
      });
      await changed(ctx, team._id, args, "invites");
      // The invitee is not on the team yet, so their apps learn about it from this bump.
      await bumpInbox(ctx, to);
      return { id, teamId: team._id, toUsername: to };
    });
  },
});

export const respondToInvite = mutation({
  args: {
    ...actorArgs,
    inviteId: v.string(),
    accept: v.boolean(),
    consent: v.optional(v.object(consentFields)),
  },
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => {
      const inviteId = ctx.db.normalizeId("teamInvites", args.inviteId);
      const invite = inviteId ? await ctx.db.get(inviteId) : null;
      if (!invite || invite.status !== "pending" || invite.toUsername !== args.username) {
        throw new Failure(404, "invite_not_found", "Invite not found or already answered.");
      }
      const consent = { ...DEFAULT_CONSENT, ...(args.consent ?? {}) };
      if (!args.accept) {
        await ctx.db.patch(invite._id, { status: "declined", respondedAt: Date.now() });
        // Same person's other devices drop the invite on their next wake-up.
        await bumpInbox(ctx, args.username);
        return { teamId: invite.teamId, accepted: false };
      }
      const team = await ctx.db.get(invite.teamId);
      if (!team) throw new Failure(404, "invite_not_found", "Invite not found or already answered.");
      await ensureUser(ctx, args);
      const existing = await membershipOf(ctx, team._id, args.userId);
      if (!existing) {
        const members = await ctx.db
          .query("teamMembers")
          .withIndex("by_team", (q) => q.eq("teamId", team._id))
          .collect();
        if (members.length >= LIMITS.membersPerTeam) throw new Failure(409, "team_full", "This team is full.");
        await ctx.db.insert("teamMembers", {
          teamId: team._id,
          userId: args.userId,
          role: "member",
          joinedAt: Date.now(),
          ...consentRow(consent),
        });
        await changed(ctx, team._id, args, "members");
      }
      await ctx.db.patch(invite._id, { status: "accepted", respondedAt: Date.now() });
      await bumpInbox(ctx, args.username);
      return { teamId: team._id, accepted: true };
    });
  },
});

export const updateConsent = mutation({
  args: { ...actorArgs, teamId: v.string(), patch: v.object(consentFields) },
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => {
      const team = await teamOrFail(ctx, args.teamId);
      const me = await requireMember(ctx, team._id, args.userId);
      const patch: Partial<MemberConsent> = Object.fromEntries(
        Object.entries(args.patch).filter(([, value]) => value !== undefined),
      );
      if (Object.keys(patch).length === 0) {
        throw new Failure(400, "invalid_consent", "No consent fields provided.");
      }
      await ctx.db.patch(me._id, consentRow({ ...consentOf(me), ...patch }));
      // Withdrawing consent takes effect immediately and removes what depended on it.
      if (patch.shareSubscription === false) {
        const subs = await ctx.db
          .query("teamSubscriptions")
          .withIndex("by_team", (q) => q.eq("teamId", team._id))
          .collect();
        for (const sub of subs) {
          if (sub.ownerUserId === args.userId && sub.enabled) await ctx.db.patch(sub._id, { enabled: false });
        }
      }
      if (patch.learnProfile === false) await deleteNotesOf(ctx, team._id, args.userId);
      if (patch.allowSparkyThreads === false) await dropQueuedWork(ctx, team._id, args.userId);
      await changed(ctx, team._id, args, "members");
      return { ok: true };
    });
  },
});

// ---- writes: chat and @Sparky -----------------------------------------------

export const sendMessage = mutation({
  args: { ...actorArgs, teamId: v.string(), text: v.string() },
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => {
      const team = await teamOrFail(ctx, args.teamId);
      await ensureUser(ctx, args);
      await requireMember(ctx, team._id, args.userId);
      const text = args.text.trim();
      if (!text) throw new Failure(400, "empty_message", "Message is empty.");
      if (text.length > LIMITS.messageChars) {
        throw new Failure(400, "message_too_long", `Messages are limited to ${LIMITS.messageChars} characters.`);
      }
      await consumeRateLimit(ctx, team._id, args.userId);

      const loaded = await loadTeam(ctx, team);
      const messageId = newId("msg");
      await appendEvent(ctx, team._id, "message.created", args.userId, {
        id: messageId,
        author: { kind: "member", userId: args.userId },
        text,
      });
      const userMessage: ChatMessage = {
        id: messageId,
        author: { kind: "member", username: args.username },
        text,
        createdAt: Date.now(),
      };
      let after = learnFromMessage(
        { ...loaded.team, messages: [...loaded.team.messages, userMessage] },
        userMessage,
      );
      if (mentionsSparky(text)) {
        const outcome = runSparky(after, args.username, text);
        after = outcome.team;
        await applyAgentDiff(ctx, team._id, args, loaded.team, after, loaded.userIdByName);
        if (outcome.kind === "model") {
          // Answered on the requester's machine with their own provider login.
          // Nothing runs here, and the Worker never sees a model credential.
          const now = Date.now();
          await ctx.db.insert("teamSparkyRequests", {
            teamId: team._id,
            requestedBy: args.userId,
            status: "queued",
            systemPrompt: outcome.systemPrompt,
            prompt: stripSparkyMention(text) || text,
            model: outcome.model,
            createdAt: now,
            updatedAt: now,
          });
          await appendEvent(ctx, team._id, "message.created", null, {
            id: newId("msg"),
            author: { kind: "sparky" },
            text: `Working on it on @${args.username}'s machine.`,
          });
        } else {
          await appendEvent(ctx, team._id, "message.created", null, {
            id: newId("msg"),
            author: { kind: "sparky" },
            text: outcome.reply,
          });
        }
      } else {
        await applyAgentDiff(ctx, team._id, args, loaded.team, after, loaded.userIdByName);
      }
      const latest = await ctx.db.get(team._id);
      return { seq: latest?.lastSeq ?? 0 };
    });
  },
});

/**
 * Writes what the shared `@Sparky` logic changed. It only touches features,
 * the default model, threads and learned notes. The agent has already applied
 * its permission checks, and consent is re-checked here before any assignment.
 */
async function applyAgentDiff(
  ctx: Writer,
  teamId: Id<"teams">,
  actor: Actor,
  before: Team,
  after: Team,
  userIdByName: ReadonlyMap<string, string>,
): Promise<void> {
  if (before.defaultModel !== after.defaultModel) {
    await ctx.db.patch(teamId, { defaultModel: after.defaultModel });
    await changed(ctx, teamId, actor, "team");
  }

  const featureRows = await ctx.db
    .query("teamFeatures")
    .withIndex("by_team", (q) => q.eq("teamId", teamId))
    .collect();
  const rowById = new Map(featureRows.map((row) => [row.featureId, row]));
  const beforeById = new Map(before.features.map((f) => [f.id, f]));
  let featuresChanged = false;
  for (const feature of after.features) {
    const fields = {
      name: feature.name.slice(0, 120),
      description: feature.description.slice(0, 2_000),
      enabled: feature.enabled,
      instructions: feature.instructions?.slice(0, 2_000) ?? null,
    };
    const row = rowById.get(feature.id);
    if (!row) {
      featuresChanged = true;
      await ctx.db.insert("teamFeatures", {
        teamId,
        featureId: feature.id,
        kind: feature.kind,
        addedBy: actor.userId,
        ...fields,
      });
    } else if (beforeById.has(feature.id) && JSON.stringify(beforeById.get(feature.id)) !== JSON.stringify(feature)) {
      featuresChanged = true;
      await ctx.db.patch(row._id, fields);
    }
  }
  for (const feature of before.features) {
    if (feature.kind !== "custom" || after.features.some((f) => f.id === feature.id)) continue;
    const row = rowById.get(feature.id);
    if (row) await ctx.db.delete(row._id);
    featuresChanged = true;
  }
  if (featuresChanged) await changed(ctx, teamId, actor, "features");

  const knownThreads = new Set(before.threads.map((t) => t.id));
  for (const thread of after.threads) {
    if (knownThreads.has(thread.id)) continue;
    const threadId = await ctx.db.insert("teamThreads", {
      teamId,
      title: thread.title.slice(0, 200),
      prompt: thread.prompt.slice(0, 2_000),
      createdBy: actor.userId,
      createdAt: Date.now(),
      skipped: thread.skipped
        .map((name) => userIdByName.get(name))
        .filter((id): id is string => id !== undefined),
    });
    for (const [username, status] of Object.entries(thread.assignees)) {
      const userId = userIdByName.get(username);
      const member = after.members.find((m) => m.username === username);
      if (userId && member?.consent.allowSparkyThreads && status === "queued") {
        await ctx.db.insert("teamAssignees", { threadId, teamId, userId, status: "queued" });
      }
    }
    await changed(ctx, teamId, actor, "threads");
  }

  const knownNotes = new Set(before.profileNotes.map((n) => n.id));
  for (const note of after.profileNotes) {
    if (knownNotes.has(note.id)) continue;
    const userId = userIdByName.get(note.username);
    if (!userId) continue;
    await ctx.db.insert("teamNotes", {
      teamId,
      userId,
      text: note.text.slice(0, 500),
      learnedAt: note.learnedAt,
      sourceMessageId: note.sourceMessageId,
    });
  }
}

async function consumeRateLimit(ctx: Writer, teamId: Id<"teams">, userId: string): Promise<void> {
  const key = `${teamId}:${userId}`;
  const row = await ctx.db.query("rateWindows").withIndex("by_key", (q) => q.eq("key", key)).unique();
  const now = Date.now();
  const recent = (row?.times ?? []).filter((time) => time > now - 60_000);
  if (recent.length >= LIMITS.messagesPerMinute) {
    throw new Failure(429, "rate_limited", "You're sending messages too fast.");
  }
  if (row) await ctx.db.patch(row._id, { times: [...recent, now] });
  else await ctx.db.insert("rateWindows", { key, times: [now] });
}

// ---- writes: features, model, subscriptions, projects, notes, threads -------

export const setFeatureEnabled = mutation({
  args: { ...actorArgs, teamId: v.string(), featureId: v.string(), enabled: v.boolean() },
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => {
      const team = await teamOrFail(ctx, args.teamId);
      await requireAdmin(ctx, team._id, args.userId);
      const row = await featureRow(ctx, team._id, args.featureId);
      await ctx.db.patch(row._id, { enabled: args.enabled });
      await changed(ctx, team._id, args, "features");
      return { ok: true };
    });
  },
});

export const removeFeature = mutation({
  args: { ...actorArgs, teamId: v.string(), featureId: v.string() },
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => {
      const team = await teamOrFail(ctx, args.teamId);
      await requireAdmin(ctx, team._id, args.userId);
      const row = await featureRow(ctx, team._id, args.featureId);
      if (row.kind !== "custom") {
        throw new Failure(404, "feature_not_found", "Custom feature not found (built-in features can only be turned off).");
      }
      await ctx.db.delete(row._id);
      await changed(ctx, team._id, args, "features");
      return { ok: true };
    });
  },
});

async function featureRow(ctx: Reader, teamId: Id<"teams">, featureId: string) {
  const row = await ctx.db
    .query("teamFeatures")
    .withIndex("by_team", (q) => q.eq("teamId", teamId))
    .collect()
    .then((rows) => rows.find((candidate) => candidate.featureId === featureId));
  if (!row) throw new Failure(404, "feature_not_found", "Feature not found.");
  return row;
}

export const setShareNotesWithReplies = mutation({
  args: { ...actorArgs, teamId: v.string(), enabled: v.boolean() },
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => {
      const team = await teamOrFail(ctx, args.teamId);
      await requireAdmin(ctx, team._id, args.userId);
      await ctx.db.patch(team._id, { shareNotesWithReplies: args.enabled });
      await changed(ctx, team._id, args, "team");
      return { ok: true };
    });
  },
});

export const setDefaultModel = mutation({
  args: { ...actorArgs, teamId: v.string(), model: v.string() },
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => {
      const team = await teamOrFail(ctx, args.teamId);
      await requireAdmin(ctx, team._id, args.userId);
      if (!/^[\w.:/-]{1,100}$/u.test(args.model)) throw new Failure(400, "invalid_model", "Invalid model id.");
      await ctx.db.patch(team._id, { defaultModel: args.model });
      await changed(ctx, team._id, args, "team");
      return { ok: true };
    });
  },
});

const PROVIDERS = ["ChatGPT", "Claude", "Gemini", "Other"] as const;

export const addSubscription = mutation({
  args: { ...actorArgs, teamId: v.string(), provider: v.string(), plan: v.string() },
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => {
      const team = await teamOrFail(ctx, args.teamId);
      const me = await requireMember(ctx, team._id, args.userId);
      if (!me.shareSubscription) {
        throw new Failure(409, "sharing_not_allowed", "Turn on “Let the team use my model subscription” first.");
      }
      if (!(PROVIDERS as readonly string[]).includes(args.provider)) {
        throw new Failure(400, "invalid_provider", "Unknown provider.");
      }
      const id = await ctx.db.insert("teamSubscriptions", {
        teamId: team._id,
        ownerUserId: args.userId,
        provider: args.provider,
        plan: args.plan.trim().slice(0, 40) || "Plus",
        enabled: true,
      });
      await changed(ctx, team._id, args, "subscriptions");
      return { id };
    });
  },
});

export const setSubscriptionEnabled = mutation({
  args: { ...actorArgs, teamId: v.string(), subscriptionId: v.string(), enabled: v.boolean() },
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => {
      const team = await teamOrFail(ctx, args.teamId);
      const me = await requireMember(ctx, team._id, args.userId);
      if (args.enabled && !me.shareSubscription) {
        throw new Failure(409, "sharing_not_allowed", "You haven't allowed sharing your subscription.");
      }
      const sub = await ownSubscription(ctx, team._id, args.userId, args.subscriptionId);
      await ctx.db.patch(sub._id, { enabled: args.enabled });
      await changed(ctx, team._id, args, "subscriptions");
      return { ok: true };
    });
  },
});

export const removeSubscription = mutation({
  args: { ...actorArgs, teamId: v.string(), subscriptionId: v.string() },
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => {
      const team = await teamOrFail(ctx, args.teamId);
      await requireMember(ctx, team._id, args.userId);
      const sub = await ownSubscription(ctx, team._id, args.userId, args.subscriptionId);
      await ctx.db.delete(sub._id);
      await changed(ctx, team._id, args, "subscriptions");
      return { ok: true };
    });
  },
});

async function ownSubscription(ctx: Reader, teamId: Id<"teams">, userId: string, subscriptionId: string) {
  const id = ctx.db.normalizeId("teamSubscriptions", subscriptionId);
  const sub = id ? await ctx.db.get(id) : null;
  if (!sub || sub.teamId !== teamId || sub.ownerUserId !== userId) {
    throw new Failure(404, "subscription_not_found", "Subscription not found.");
  }
  return sub;
}

export const addProject = mutation({
  args: { ...actorArgs, teamId: v.string(), repo: v.string() },
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => {
      const team = await teamOrFail(ctx, args.teamId);
      await requireMember(ctx, team._id, args.userId);
      const repo = normalizeRepo(args.repo);
      if (!repo) throw new Failure(400, "invalid_repo", "Enter a GitHub repo as owner/name.");
      const existing = await ctx.db
        .query("teamProjects")
        .withIndex("by_team", (q) => q.eq("teamId", team._id))
        .collect();
      if (existing.some((p) => p.repo.toLowerCase() === repo.toLowerCase())) {
        throw new Failure(409, "project_exists", "That repo is already added.");
      }
      const id = await ctx.db.insert("teamProjects", {
        teamId: team._id,
        repo,
        addedBy: args.userId,
        addedAt: Date.now(),
      });
      await changed(ctx, team._id, args, "projects");
      return { id, repo };
    });
  },
});

export const removeProject = mutation({
  args: { ...actorArgs, teamId: v.string(), projectId: v.string() },
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => {
      const team = await teamOrFail(ctx, args.teamId);
      await requireAdmin(ctx, team._id, args.userId);
      const id = ctx.db.normalizeId("teamProjects", args.projectId);
      const project = id ? await ctx.db.get(id) : null;
      if (!project || project.teamId !== team._id) throw new Failure(404, "project_not_found", "Project not found.");
      await ctx.db.delete(project._id);
      await changed(ctx, team._id, args, "projects");
      return { ok: true };
    });
  },
});

/** Deletes one of the caller's notes, or all of them when `noteId` is omitted. */
export const deleteNote = mutation({
  args: { ...actorArgs, teamId: v.string(), noteId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => {
      const team = await teamOrFail(ctx, args.teamId);
      await requireMember(ctx, team._id, args.userId);
      if (args.noteId === undefined) {
        await deleteNotesOf(ctx, team._id, args.userId);
        return { ok: true };
      }
      // Always scoped to the caller: nobody can delete someone else's notes.
      const id = ctx.db.normalizeId("teamNotes", args.noteId);
      const note = id ? await ctx.db.get(id) : null;
      if (!note || note.teamId !== team._id || note.userId !== args.userId) {
        throw new Failure(404, "note_not_found", "Note not found.");
      }
      await ctx.db.delete(note._id);
      return { ok: true };
    });
  },
});

export const setThreadStatus = mutation({
  args: { ...actorArgs, teamId: v.string(), threadId: v.string(), status: threadStatus },
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => {
      const team = await teamOrFail(ctx, args.teamId);
      await requireMember(ctx, team._id, args.userId);
      const threadId = ctx.db.normalizeId("teamThreads", args.threadId);
      const thread = threadId ? await ctx.db.get(threadId) : null;
      const assignment = thread
        ? (await ctx.db.query("teamAssignees").withIndex("by_thread", (q) => q.eq("threadId", thread._id)).collect())
            .find((a) => a.userId === args.userId && a.status === "queued")
        : undefined;
      if (!thread || thread.teamId !== team._id || !assignment) {
        throw new Failure(409, "not_queued", "That thread isn't queued for you.");
      }
      await ctx.db.patch(assignment._id, { status: args.status });
      await changed(ctx, team._id, args, "threads");
      return { ok: true };
    });
  },
});

// ---- team @Sparky requests (answered on the requester's machine) -------------

const STALE_CLAIM_MS = 3 * 60_000;
const MAX_REPLY_CHARS = 8_000;

async function sparkyRequestFor(ctx: Reader, teamId: Id<"teams">, userId: string, requestId: string) {
  const id = ctx.db.normalizeId("teamSparkyRequests", requestId);
  const row = id ? await ctx.db.get(id) : null;
  // Only the requester can see or act on their request. Anyone else gets "not found".
  if (!row || row.teamId !== teamId || row.requestedBy !== userId) {
    throw new Failure(404, "request_not_found", "Request not found.");
  }
  return row;
}

/** Requests waiting for this user's desktop, across the teams they still belong to. */
export const pendingSparkyRequests = query({
  args: actorArgs,
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => {
      const queued = await ctx.db
        .query("teamSparkyRequests")
        .withIndex("by_requester_status", (q) => q.eq("requestedBy", args.userId).eq("status", "queued"))
        .collect();
      const cutoff = Date.now() - STALE_CLAIM_MS;
      const abandoned = (
        await ctx.db
          .query("teamSparkyRequests")
          .withIndex("by_requester_status", (q) => q.eq("requestedBy", args.userId).eq("status", "running"))
          .collect()
      ).filter((row) => row.updatedAt < cutoff);
      const requests = [];
      for (const row of [...queued, ...abandoned]) {
        if (!(await membershipOf(ctx, row.teamId, args.userId))) continue;
        requests.push({ teamId: row.teamId, requestId: row._id, createdAt: row.createdAt });
      }
      return { requests };
    });
  },
});

/** Marks a request as running for this desktop and returns what the desktop needs to answer it. */
export const claimSparkyRequest = mutation({
  args: { ...actorArgs, teamId: v.string(), requestId: v.string() },
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => {
      const team = await teamOrFail(ctx, args.teamId);
      await requireMember(ctx, team._id, args.userId);
      const row = await sparkyRequestFor(ctx, team._id, args.userId, args.requestId);
      const claimable =
        row.status === "queued" ||
        (row.status === "running" && row.updatedAt < Date.now() - STALE_CLAIM_MS);
      if (!claimable) throw new Failure(409, "not_claimable", "This request was already picked up.");
      await ctx.db.patch(row._id, { status: "running", updatedAt: Date.now() });
      return { systemPrompt: row.systemPrompt, prompt: row.prompt, model: row.model };
    });
  },
});

/** Posts the answer (or a short failure note) into team chat and closes the request. */
export const completeSparkyRequest = mutation({
  args: {
    ...actorArgs,
    teamId: v.string(),
    requestId: v.string(),
    text: v.optional(v.string()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    assertWorker(args.workerSecret);
    return attempt(async () => {
      const team = await teamOrFail(ctx, args.teamId);
      await requireMember(ctx, team._id, args.userId);
      const row = await sparkyRequestFor(ctx, team._id, args.userId, args.requestId);
      if (row.status !== "running") throw new Failure(409, "not_running", "This request isn't running.");
      if ((args.text === undefined) === (args.error === undefined)) {
        throw new Failure(400, "invalid_completion", "Send either text or error.");
      }
      if (args.text !== undefined) {
        const reply = args.text.trim().slice(0, MAX_REPLY_CHARS);
        if (!reply) throw new Failure(400, "empty_reply", "The reply was empty.");
        await ctx.db.patch(row._id, { status: "done", updatedAt: Date.now() });
        await appendEvent(ctx, team._id, "message.created", null, {
          id: newId("msg"),
          author: { kind: "sparky" },
          text: reply,
        });
      } else {
        const reason = (args.error ?? "unknown error").trim().slice(0, 300) || "unknown error";
        await ctx.db.patch(row._id, { status: "failed", updatedAt: Date.now() });
        await appendEvent(ctx, team._id, "message.created", null, {
          id: newId("msg"),
          author: { kind: "sparky" },
          text: `I couldn't get an answer from @${args.username}'s machine: ${reason}`,
        });
      }
      return { ok: true };
    });
  },
});

// ---- deletion helpers --------------------------------------------------------

function consentOf(row: Doc<"teamMembers">): MemberConsent {
  return {
    allowSparkyThreads: row.allowSparkyThreads,
    shareSubscription: row.shareSubscription,
    useTeamSubscriptions: row.useTeamSubscriptions,
    learnProfile: row.learnProfile,
  };
}

function consentRow(consent: MemberConsent) {
  return {
    allowSparkyThreads: consent.allowSparkyThreads,
    shareSubscription: consent.shareSubscription,
    useTeamSubscriptions: consent.useTeamSubscriptions,
    learnProfile: consent.learnProfile,
  };
}

async function deleteNotesOf(ctx: Writer, teamId: Id<"teams">, userId: string): Promise<void> {
  const notes = await ctx.db.query("teamNotes").withIndex("by_team", (q) => q.eq("teamId", teamId)).collect();
  for (const note of notes) if (note.userId === userId) await ctx.db.delete(note._id);
}

/** Queued (not yet started) work for a member is withdrawn when they stop allowing dispatch. */
async function dropQueuedWork(ctx: Writer, teamId: Id<"teams">, userId: string): Promise<void> {
  const assignments = await ctx.db.query("teamAssignees").withIndex("by_team", (q) => q.eq("teamId", teamId)).collect();
  for (const a of assignments) {
    if (a.userId === userId && a.status === "queued") await ctx.db.delete(a._id);
  }
}

/** Removes what a member leaves behind: their subscriptions, notes and queued work. */
async function removeMemberData(ctx: Writer, teamId: Id<"teams">, userId: string): Promise<void> {
  const requests = await ctx.db
    .query("teamSparkyRequests")
    .withIndex("by_team", (q) => q.eq("teamId", teamId))
    .collect();
  for (const row of requests) {
    if (row.requestedBy === userId && row.status === "queued") await ctx.db.delete(row._id);
  }
  const subs = await ctx.db.query("teamSubscriptions").withIndex("by_team", (q) => q.eq("teamId", teamId)).collect();
  for (const sub of subs) if (sub.ownerUserId === userId) await ctx.db.delete(sub._id);
  await deleteNotesOf(ctx, teamId, userId);
  await dropQueuedWork(ctx, teamId, userId);
}

async function deleteTeamCascade(ctx: Writer, teamId: Id<"teams">): Promise<void> {
  const members = await ctx.db.query("teamMembers").withIndex("by_team", (q) => q.eq("teamId", teamId)).collect();
  for (const row of members) await ctx.db.delete(row._id);
  const invites = await ctx.db.query("teamInvites").withIndex("by_team", (q) => q.eq("teamId", teamId)).collect();
  for (const row of invites) await ctx.db.delete(row._id);
  const events = await ctx.db.query("teamEvents").withIndex("by_team_seq", (q) => q.eq("teamId", teamId)).collect();
  for (const row of events) await ctx.db.delete(row._id);
  const features = await ctx.db.query("teamFeatures").withIndex("by_team", (q) => q.eq("teamId", teamId)).collect();
  for (const row of features) await ctx.db.delete(row._id);
  const subs = await ctx.db.query("teamSubscriptions").withIndex("by_team", (q) => q.eq("teamId", teamId)).collect();
  for (const row of subs) await ctx.db.delete(row._id);
  const projects = await ctx.db.query("teamProjects").withIndex("by_team", (q) => q.eq("teamId", teamId)).collect();
  for (const row of projects) await ctx.db.delete(row._id);
  const notes = await ctx.db.query("teamNotes").withIndex("by_team", (q) => q.eq("teamId", teamId)).collect();
  for (const row of notes) await ctx.db.delete(row._id);
  const threads = await ctx.db.query("teamThreads").withIndex("by_team", (q) => q.eq("teamId", teamId)).collect();
  for (const thread of threads) {
    const assignees = await ctx.db.query("teamAssignees").withIndex("by_thread", (q) => q.eq("threadId", thread._id)).collect();
    for (const a of assignees) await ctx.db.delete(a._id);
    await ctx.db.delete(thread._id);
  }
  const requests = await ctx.db
    .query("teamSparkyRequests")
    .withIndex("by_team", (q) => q.eq("teamId", teamId))
    .collect();
  for (const row of requests) await ctx.db.delete(row._id);
  const prefix = `${teamId}:`;
  const windows = await ctx.db
    .query("rateWindows")
    .withIndex("by_key", (q) => q.gte("key", prefix).lt("key", `${prefix}￿`))
    .collect();
  for (const window of windows) await ctx.db.delete(window._id);
  await ctx.db.delete(teamId);
}
