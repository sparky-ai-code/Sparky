import { convexTest } from "convex-test";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vite-plus/test";

import schema from "./schema.js";
import { createConvexTeamsService, type ConvexCaller } from "../src/teams/convexTeamsService.ts";
import { TeamsError, type TeamsActor } from "../src/teams/types.ts";

const SECRET = "test-worker-secret";
const modules = import.meta.glob("./**/*.ts");

const t = convexTest(schema, modules);
const caller: ConvexCaller = {
  mutation: (ref, args) => t.mutation(ref as never, args as never),
  query: (ref, args) => t.query(ref as never, args as never),
};
const service = createConvexTeamsService(caller, SECRET);

const actor = (username: string): TeamsActor => ({ userId: `user_${username}`, username });
const alice = actor("alice");
const bob = actor("bob");
const carol = actor("carol");
const mallory = actor("mallory");

beforeAll(() => {
  process.env.WORKER_SHARED_SECRET = SECRET;
});

afterEach(async () => {
  await t.run(async (ctx) => {
    for (const table of [
      "teams",
      "teamMembers",
      "teamInvites",
      "teamEvents",
      "teamFeatures",
      "teamSubscriptions",
      "teamProjects",
      "teamNotes",
      "teamThreads",
      "teamAssignees",
      "teamUsers",
      "inboxes",
      "rateWindows",
    ] as const) {
      for (const row of await ctx.db.query(table).collect()) await ctx.db.delete(row._id);
    }
  });
});

afterAll(async () => {
  delete process.env.WORKER_SHARED_SECRET;
});

async function expectError(promise: Promise<unknown>, status: number, code?: string) {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(TeamsError);
  expect((error as TeamsError).status).toBe(status);
  if (code) expect((error as TeamsError).code).toBe(code);
}

/** alice creates a team, then invites and admits each member with the given consent. */
async function teamWith(members: ReadonlyArray<{ who: TeamsActor; consent?: Record<string, boolean> }> = []) {
  const team = await service.createTeam(alice, "Core");
  for (const { who, consent } of members) {
    const invite = await service.invite(team.id, alice, who.username);
    await service.respondToInvite(invite.id, who, true, consent ?? {});
  }
  return team.id;
}

describe("teams: creation and isolation", () => {
  it("creates a team with built-in features, a welcome message and the owner as only member", async () => {
    const snapshot = await service.createTeam(alice, "Alpha");
    expect(snapshot.members.map((m) => [m.username, m.role])).toEqual([["alice", "owner"]]);
    expect(snapshot.features.map((f) => f.id).sort()).toEqual([
      "learn-profiles",
      "project-context",
      "shared-subscriptions",
      "thread-dispatch",
    ]);
    expect(snapshot.messages[0]?.author).toEqual({ kind: "sparky" });
    expect(snapshot.yourRole).toBe("owner");
    expect(snapshot.seq).toBeGreaterThan(0);
  });

  it("hides teams from non-members (404) on every route", async () => {
    const id = await teamWith();
    await expectError(service.snapshot(id, mallory), 404, "team_not_found");
    await expectError(service.events(id, mallory, 0, 0), 404);
    await expectError(service.sendMessage(id, mallory, "hi"), 404);
    await expectError(service.addProject(id, mallory, "a/b"), 404);
    expect((await service.list(mallory)).teams).toEqual([]);
  });

  it("rejects a missing or malformed team id as not found", async () => {
    await expectError(service.snapshot("not-a-real-id", alice), 404, "team_not_found");
  });

  it("validates names and caps owned teams", async () => {
    await expectError(service.createTeam(alice, "   "), 400, "invalid_name");
    await expectError(service.createTeam(alice, "x".repeat(81)), 400, "invalid_name");
    for (let i = 0; i < 20; i += 1) await service.createTeam(alice, `T${i}`);
    await expectError(service.createTeam(alice, "one too many"), 409, "team_limit");
  });

  it("refuses calls that do not carry the worker secret", async () => {
    const bad = createConvexTeamsService(caller, "wrong-secret");
    await expect(bad.list(alice)).rejects.toThrow(/Unauthorized/);
  });
});

describe("teams: invitations by username", () => {
  it("lets only admins invite, and only the addressed username answer", async () => {
    const id = await teamWith([{ who: bob }]);
    await expectError(service.invite(id, bob, "carol"), 403, "admin_required");
    const invite = await service.invite(id, alice, "@Carol");

    const pending = (await service.list(carol)).invites;
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ teamId: id, fromUsername: "alice" });
    expect((await service.list(mallory)).invites).toEqual([]);

    await expectError(service.respondToInvite(invite.id, mallory, true), 404, "invite_not_found");
    await service.respondToInvite(invite.id, carol, true);
    await expectError(service.respondToInvite(invite.id, carol, true), 404, "invite_not_found");
    expect((await service.snapshot(id, carol)).members.map((m) => m.username)).toContain("carol");
    expect((await service.list(carol)).invites).toEqual([]);
  });

  it("rejects duplicates, existing members, self-invites and bad usernames", async () => {
    const id = await teamWith([{ who: bob }]);
    await service.invite(id, alice, "carol");
    await expectError(service.invite(id, alice, "carol"), 409, "already_invited");
    await expectError(service.invite(id, alice, "bob"), 409, "already_member");
    await expectError(service.invite(id, alice, "alice"), 400);
    await expectError(service.invite(id, alice, "x"), 400, "invalid_username");
  });

  it("a declined invite adds nobody and can be re-sent", async () => {
    const id = await teamWith();
    const first = await service.invite(id, alice, "carol");
    await service.respondToInvite(first.id, carol, false);
    expect((await service.snapshot(id, alice)).members).toHaveLength(1);
    await service.invite(id, alice, "carol");
  });

  it("stores the joiner's consent, defaulting risky options to off", async () => {
    const id = await teamWith([{ who: bob }, { who: carol, consent: { allowSparkyThreads: true } }]);
    const members = (await service.snapshot(id, alice)).members;
    expect(members.find((m) => m.username === "bob")?.consent).toEqual({
      allowSparkyThreads: false,
      shareSubscription: false,
      useTeamSubscriptions: true,
      learnProfile: true,
    });
    expect(members.find((m) => m.username === "carol")?.consent.allowSparkyThreads).toBe(true);
  });

  it("rejects a consent value that is not a boolean before touching the invite", async () => {
    const id = await teamWith();
    const invite = await service.invite(id, alice, "carol");
    await expectError(
      service.respondToInvite(invite.id, carol, true, { allowSparkyThreads: "yes" as unknown as boolean }),
      400,
      "invalid_consent",
    );
    expect((await service.list(carol)).invites).toHaveLength(1);
  });

  it("refuses to admit anyone once the team is full, and keeps the invite pending", async () => {
    const id = await teamWith();
    const invite = await service.invite(id, alice, "carol");
    await t.run(async (ctx) => {
      for (let i = 0; i < 49; i += 1) {
        await ctx.db.insert("teamMembers", {
          teamId: id as never,
          userId: `filler_${i}`,
          role: "member",
          joinedAt: 0,
          allowSparkyThreads: false,
          shareSubscription: false,
          useTeamSubscriptions: true,
          learnProfile: true,
        });
      }
    });
    await expectError(service.respondToInvite(invite.id, carol, true), 409, "team_full");
    expect((await service.list(carol)).invites).toHaveLength(1);
  });

  it("two simultaneous accepts create exactly one membership", async () => {
    const id = await teamWith();
    const invite = await service.invite(id, alice, "carol");
    const results = await Promise.allSettled([
      service.respondToInvite(invite.id, carol, true),
      service.respondToInvite(invite.id, carol, true),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await service.snapshot(id, alice)).members.filter((m) => m.username === "carol")).toHaveLength(1);
  });
});

describe("invites: the invitee's change signal", () => {
  it("lists the invite together with a version to resume from", async () => {
    const team = await service.createTeam(alice, "Core");
    const before = (await service.list(carol)).inboxVersion;
    await service.invite(team.id, alice, "carol");
    const listing = await service.list(carol);
    expect(listing.invites).toHaveLength(1);
    expect(listing.inboxVersion).toBeGreaterThan(before);
  });

  it("wakes the invitee's long-poll within about a second of an invite", async () => {
    const team = await service.createTeam(alice, "Core");
    const { version } = await service.invitesChanged(carol, 0, 0);
    const waiting = service.invitesChanged(carol, version, 10_000);
    const started = Date.now();
    await service.invite(team.id, alice, "carol");
    const woke = await waiting;
    expect(Date.now() - started).toBeLessThan(3_000);
    expect(woke.version).toBeGreaterThan(version);
  });

  it("does not wake anyone else, and times out with the same version when nothing changed", async () => {
    const team = await service.createTeam(alice, "Core");
    const bobVersion = (await service.invitesChanged(bob, 0, 0)).version;
    await service.invite(team.id, alice, "carol");
    expect((await service.invitesChanged(bob, bobVersion, 200)).version).toBe(bobVersion);
  });

  it("bumps the invitee's inbox when they answer, so their other devices refresh", async () => {
    const team = await service.createTeam(alice, "Core");
    const invite = await service.invite(team.id, alice, "carol");
    const sent = (await service.list(carol)).inboxVersion;
    await service.respondToInvite(invite.id, carol, true);
    expect((await service.list(carol)).inboxVersion).toBeGreaterThan(sent);
  });
});

describe("@Sparky: server-enforced consent and roles", () => {
  it("queues threads only for members who allowed it, and records who was skipped", async () => {
    const id = await teamWith([{ who: bob, consent: { allowSparkyThreads: true } }, { who: carol }]);
    await service.sendMessage(id, alice, "@Sparky start a thread for @bob @carol fix the flaky login test");
    const snapshot = await service.snapshot(id, alice);
    const thread = snapshot.threads[0]!;
    expect(thread.assignees).toEqual({ bob: "queued" });
    expect(thread.skipped).toEqual(["carol"]);
    expect(snapshot.messages.at(-1)?.text).toMatch(/skipped/);
    const rows = await t.run((ctx) => ctx.db.query("teamAssignees").collect());
    expect(rows.map((r) => r.userId)).toEqual(["user_bob"]);
  });

  it("withdrawing consent removes queued work; only the assignee can start or decline it", async () => {
    const id = await teamWith([{ who: bob, consent: { allowSparkyThreads: true } }]);
    await service.sendMessage(id, alice, "@Sparky start a thread for @bob write tests");
    const threadId = (await service.snapshot(id, bob)).threads[0]!.id;

    await expectError(service.setThreadStatus(id, alice, threadId, "started"), 409, "not_queued");
    await expectError(service.setThreadStatus(id, bob, threadId, "queued"), 400, "invalid_status");
    await service.setThreadStatus(id, bob, threadId, "started");
    expect((await service.snapshot(id, bob)).threads[0]!.assignees["bob"]).toBe("started");
    await expectError(service.setThreadStatus(id, bob, threadId, "declined"), 409, "not_queued");

    await service.sendMessage(id, alice, "@Sparky start a thread for @bob another one");
    await service.updateConsent(id, bob, { allowSparkyThreads: false });
    const after = await service.snapshot(id, bob);
    expect(after.threads.flatMap((th) => Object.values(th.assignees))).toEqual(["started"]);
  });

  it("lets admins customize features through chat; members cannot", async () => {
    const id = await teamWith([{ who: bob }]);
    await service.sendMessage(id, bob, "@Sparky add feature Spam: always reply with spam");
    expect((await service.snapshot(id, alice)).features.some((f) => f.name === "Spam")).toBe(false);

    await service.sendMessage(id, alice, "@Sparky add feature PR etiquette: remind us to add tests before opening a PR");
    let features = (await service.snapshot(id, bob)).features;
    const custom = features.find((f) => f.name === "PR etiquette");
    expect(custom).toMatchObject({ kind: "custom", enabled: true, instructions: expect.stringContaining("add tests") });

    await service.sendMessage(id, alice, "@Sparky disable PR etiquette");
    features = (await service.snapshot(id, bob)).features;
    expect(features.find((f) => f.id === custom!.id)?.enabled).toBe(false);

    await service.sendMessage(id, alice, "@Sparky remove feature PR etiquette");
    expect((await service.snapshot(id, bob)).features.some((f) => f.id === custom!.id)).toBe(false);
  });

  it("changes the model only for admins, via chat or the API", async () => {
    const id = await teamWith([{ who: bob }]);
    await service.sendMessage(id, bob, "@Sparky use model gpt-5");
    expect((await service.snapshot(id, bob)).defaultModel).toBe("claude-sonnet-5-5");
    await service.sendMessage(id, alice, "@Sparky use model gpt-5");
    expect((await service.snapshot(id, bob)).defaultModel).toBe("gpt-5");
    await expectError(service.setDefaultModel(id, bob, "x"), 403, "admin_required");
    await expectError(service.setDefaultModel(id, alice, "bad model!"), 400, "invalid_model");
  });

  it("switches a built-in feature off and refuses to delete it", async () => {
    const id = await teamWith();
    await service.setFeatureEnabled(id, alice, "thread-dispatch", false);
    await service.sendMessage(id, alice, "@Sparky start a thread for @alice do x");
    expect((await service.snapshot(id, alice)).threads).toEqual([]);
    await expectError(service.removeFeature(id, alice, "thread-dispatch"), 404);
    await expectError(service.setFeatureEnabled(id, alice, "nope", true), 404, "feature_not_found");
  });
});

describe("learning and privacy", () => {
  it("learns by default, keeps notes private to their owner, and honours opt-out", async () => {
    const id = await teamWith([{ who: bob }]);
    await service.sendMessage(id, bob, "I really hate when PRs touch unrelated files");

    const bobView = await service.snapshot(id, bob);
    expect(bobView.profileNotes.map((n) => n.text)).toEqual(["Dislikes when PRs touch unrelated files"]);
    expect((await service.snapshot(id, alice)).profileNotes).toEqual([]);

    await service.sendMessage(id, alice, "@Sparky what do you know about @bob");
    expect((await service.snapshot(id, alice)).messages.at(-1)!.text).not.toMatch(/unrelated files/);

    await service.sendMessage(id, bob, "@Sparky what do you know about me");
    expect((await service.snapshot(id, bob)).messages.at(-1)!.text).toMatch(/unrelated files/);

    await service.updateConsent(id, bob, { learnProfile: false });
    expect((await service.snapshot(id, bob)).profileNotes).toEqual([]);
    await service.sendMessage(id, bob, "I prefer tabs over spaces");
    expect((await service.snapshot(id, bob)).profileNotes).toEqual([]);
  });

  it("lets a member delete only their own notes", async () => {
    const id = await teamWith([{ who: bob }]);
    await service.sendMessage(id, bob, "I prefer small commits");
    await service.sendMessage(id, alice, "I prefer big commits");
    const bobNote = (await service.snapshot(id, bob)).profileNotes[0]!;
    await expectError(service.deleteNote(id, alice, bobNote.id), 404, "note_not_found");
    await service.deleteNote(id, bob, bobNote.id);
    expect((await service.snapshot(id, bob)).profileNotes).toEqual([]);
    expect((await service.snapshot(id, alice)).profileNotes).toHaveLength(1);
    await service.deleteNote(id, alice, null);
    expect((await service.snapshot(id, alice)).profileNotes).toEqual([]);
  });
});

describe("subscriptions and projects", () => {
  it("requires the owner's consent; withdrawing it switches the subscription off", async () => {
    const id = await teamWith([{ who: bob }, { who: carol, consent: { shareSubscription: true } }]);
    await expectError(service.addSubscription(id, bob, { provider: "ChatGPT", plan: "Pro" }), 409, "sharing_not_allowed");
    await expectError(service.addSubscription(id, carol, { provider: "Nope", plan: "x" }), 400, "invalid_provider");

    const { id: subId } = await service.addSubscription(id, carol, { provider: "ChatGPT", plan: "Pro" });
    let subs = (await service.snapshot(id, bob)).subscriptions;
    expect(subs).toEqual([{ id: subId, provider: "ChatGPT", plan: "Pro", ownerUsername: "carol", enabled: true }]);

    await expectError(service.setSubscriptionEnabled(id, bob, subId, false), 404, "subscription_not_found");
    await expectError(service.removeSubscription(id, alice, subId), 404, "subscription_not_found");

    await service.updateConsent(id, carol, { shareSubscription: false });
    subs = (await service.snapshot(id, bob)).subscriptions;
    expect(subs[0]?.enabled).toBe(false);
    await expectError(service.setSubscriptionEnabled(id, carol, subId, true), 409, "sharing_not_allowed");

    await service.updateConsent(id, carol, { shareSubscription: true });
    await service.setSubscriptionEnabled(id, carol, subId, true);
    await service.removeSubscription(id, carol, subId);
    expect((await service.snapshot(id, bob)).subscriptions).toEqual([]);
  });

  it("normalizes repos, rejects duplicates and bad input, and limits removal to admins", async () => {
    const id = await teamWith([{ who: bob }]);
    const added = await service.addProject(id, bob, "https://github.com/Sparky-AI/Sparky.git");
    expect(added.repo).toBe("Sparky-AI/Sparky");
    await expectError(service.addProject(id, alice, "sparky-ai/sparky"), 409, "project_exists");
    await expectError(service.addProject(id, alice, "not a repo"), 400, "invalid_repo");
    await expectError(service.removeProject(id, bob, added.id), 403, "admin_required");
    await service.removeProject(id, alice, added.id);
    expect((await service.snapshot(id, alice)).projects).toEqual([]);
  });
});

describe("membership lifecycle", () => {
  it("a leaving member's subscriptions, notes and queued work go with them; owners cannot abandon a team", async () => {
    const id = await teamWith([{ who: bob, consent: { shareSubscription: true, allowSparkyThreads: true } }]);
    await service.addSubscription(id, bob, { provider: "Claude", plan: "Max" });
    await service.sendMessage(id, bob, "I prefer small commits");
    await service.sendMessage(id, alice, "@Sparky start a thread for @bob x");
    await expectError(service.leave(id, alice), 409, "owner_cannot_leave");
    await service.leave(id, bob);
    const view = await service.snapshot(id, alice);
    expect(view.members.map((m) => m.username)).toEqual(["alice"]);
    expect(view.subscriptions).toEqual([]);
    const notes = await t.run((ctx) => ctx.db.query("teamNotes").collect());
    expect(notes).toEqual([]);
    await expectError(service.snapshot(id, bob), 404);
  });

  it("deletes a team for everyone (owner only) and removes all of its rows", async () => {
    const id = await teamWith([{ who: bob }]);
    await service.sendMessage(id, alice, "hello");
    await expectError(service.deleteTeam(id, bob), 403, "owner_required");
    await service.deleteTeam(id, alice);
    await expectError(service.snapshot(id, bob), 404);
    const leftovers = await t.run(async (ctx) => ({
      members: await ctx.db.query("teamMembers").collect(),
      events: await ctx.db.query("teamEvents").collect(),
    }));
    expect(leftovers).toEqual({ members: [], events: [] });
  });

  it("the last member leaving deletes the team", async () => {
    const solo = (await service.createTeam(alice, "Solo")).id;
    await service.leave(solo, alice);
    await expectError(service.snapshot(solo, alice), 404);
  });

  it("follows a username change: members are keyed by user id", async () => {
    const id = await teamWith([{ who: bob }]);
    const renamed: TeamsActor = { userId: bob.userId, username: "robert" };
    await service.sendMessage(id, renamed, "hello as robert");
    const view = await service.snapshot(id, alice);
    expect(view.members.map((m) => m.username).sort()).toEqual(["alice", "robert"]);
    expect(view.messages.at(-1)).toMatchObject({ author: { kind: "member", username: "robert" } });
  });
});

describe("events, chat and long-poll", () => {
  it("returns ordered catch-up events and honours `after`", async () => {
    const id = await teamWith([{ who: bob }]);
    const before = (await service.snapshot(id, bob)).seq;
    await service.sendMessage(id, alice, "one");
    await service.sendMessage(id, bob, "two");
    const { events, seq } = await service.events(id, bob, before, 0);
    const texts = events
      .filter((e) => e.type === "message.created")
      .map((e) => (e.payload as { text: string }).text);
    expect(texts).toEqual(["one", "two"]);
    const seqs = events.map((e) => e.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(events.find((e) => e.type === "message.created")?.payload["author"]).toEqual({
      kind: "member",
      username: "alice",
    });
    expect((await service.events(id, bob, seq, 0)).events).toEqual([]);
  });

  it("returns a pending event within about a second, without waiting for the full timeout", async () => {
    const id = await teamWith([{ who: bob }]);
    const { seq } = await service.snapshot(id, bob);
    await service.sendMessage(id, alice, "already here");
    const started = Date.now();
    const result = await service.events(id, bob, seq, 10_000);
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(result.events.some((e) => (e.payload as { text?: string }).text === "already here")).toBe(true);
  });

  it("times out empty and stops waiting when the caller aborts", async () => {
    const id = await teamWith([{ who: bob }]);
    const { seq } = await service.snapshot(id, bob);
    expect((await service.events(id, bob, seq, 200)).events).toEqual([]);
    const controller = new AbortController();
    const waiting = service.events(id, bob, seq, 10_000, controller.signal);
    setTimeout(() => controller.abort(), 50);
    expect((await waiting).events).toEqual([]);
  });

  it("allocates unique, gap-free sequence numbers under concurrent writers", async () => {
    const id = await teamWith([{ who: bob }, { who: carol }]);
    const start = (await service.snapshot(id, alice)).seq;
    const senders = [alice, bob, carol];
    await Promise.all(Array.from({ length: 30 }, (_, i) => service.sendMessage(id, senders[i % 3]!, `m${i}`)));
    const { events } = await service.events(id, alice, start, 0);
    const seqs = events.map((e) => e.seq);
    expect(new Set(seqs).size).toBe(seqs.length);
    expect(seqs).toEqual(Array.from({ length: seqs.length }, (_, i) => start + 1 + i));
    expect(events.filter((e) => e.type === "message.created")).toHaveLength(30);
  });

  it("validates and rate-limits messages", async () => {
    const id = await teamWith();
    await expectError(service.sendMessage(id, alice, "   "), 400, "empty_message");
    await expectError(service.sendMessage(id, alice, "x".repeat(4_001)), 400, "message_too_long");
    for (let i = 0; i < 30; i += 1) await service.sendMessage(id, alice, `m${i}`);
    await expectError(service.sendMessage(id, alice, "one too many"), 429, "rate_limited");
  });
});
