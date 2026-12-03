import { describe, expect, it } from "vite-plus/test";

import { learnFromMessage, mentionsSparky, runSparky } from "./sparkyAgent.ts";
import {
  BUILTIN_FEATURE_IDS,
  createTeam,
  newId,
  pickSubscription,
  type Team,
} from "./teamsModel.ts";

function withMember(
  team: Team,
  username: string,
  consent: Partial<Team["members"][number]["consent"]> = {},
): Team {
  return {
    ...team,
    members: [
      ...team.members,
      {
        username,
        role: "member",
        joinedAt: 0,
        consent: {
          allowSparkyThreads: false,
          shareSubscription: false,
          useTeamSubscriptions: true,
          learnProfile: true,
          ...consent,
        },
      },
    ],
  };
}

const base = () =>
  withMember(createTeam({ name: "Core", ownerUsername: "alice" }), "bob", {
    allowSparkyThreads: true,
  });

describe("mentions", () => {
  it("detects @Sparky case-insensitively but not email-like text", () => {
    expect(mentionsSparky("hey @Sparky help")).toBe(true);
    expect(mentionsSparky("@sparky")).toBe(true);
    expect(mentionsSparky("mail me at x@sparky.io")).toBe(false);
  });
});

describe("thread dispatch", () => {
  it("queues only for members who allowed it and reports the rest", () => {
    const team = withMember(base(), "carol");
    const out = runSparky(
      team,
      "alice",
      "@Sparky start a thread for @bob @carol fix the login redirect",
    );
    expect(out.kind).toBe("handled");
    const thread = out.team.threads[0]!;
    expect(thread.assignees).toEqual({ bob: "queued" });
    expect(thread.skipped).toEqual(["carol"]);
    expect(out.reply).toContain("@carol");
    expect(out.reply).toContain("skipped");
  });

  it("does nothing when the feature is disabled", () => {
    const team = {
      ...base(),
      features: base().features.map((f) =>
        f.id === BUILTIN_FEATURE_IDS.threadDispatch ? { ...f, enabled: false } : f,
      ),
    };
    const out = runSparky(team, "alice", "@Sparky start a thread for @bob do x");
    expect(out.team.threads).toHaveLength(0);
  });
});

describe("feature customization", () => {
  it("lets admins add a custom feature that reaches the system prompt, without a new build", () => {
    const out = runSparky(
      base(),
      "alice",
      "@Sparky add feature PR etiquette: remind us to add tests before opening a PR",
    );
    const feature = out.team.features.find((f) => f.name === "PR etiquette");
    expect(feature).toMatchObject({ kind: "custom", enabled: true });
    const next = runSparky(out.team, "alice", "@Sparky what is the weather");
    expect(next.kind).toBe("model");
    if (next.kind === "model") expect(next.systemPrompt).toContain("remind us to add tests");
  });

  it("blocks non-admins from changing features", () => {
    const out = runSparky(base(), "bob", "@Sparky disable thread dispatch");
    expect(
      out.team.features.find((f) => f.id === BUILTIN_FEATURE_IDS.threadDispatch)?.enabled,
    ).toBe(true);
    expect(out.reply).toMatch(/owners and admins/);
  });

  it("disables and re-enables a built-in feature by name, and refuses to remove built-ins", () => {
    const off = runSparky(base(), "alice", "@Sparky disable shared subscriptions");
    expect(
      off.team.features.find((f) => f.id === BUILTIN_FEATURE_IDS.sharedSubscriptions)?.enabled,
    ).toBe(false);
    const on = runSparky(off.team, "alice", "@Sparky enable shared subscriptions");
    expect(
      on.team.features.find((f) => f.id === BUILTIN_FEATURE_IDS.sharedSubscriptions)?.enabled,
    ).toBe(true);
    const removed = runSparky(on.team, "alice", "@Sparky remove feature shared subscriptions");
    expect(removed.team.features).toHaveLength(on.team.features.length);
  });
});

describe("learning", () => {
  const message = (text: string, username = "bob") => ({
    id: newId("msg"),
    author: { kind: "member" as const, username },
    text,
    createdAt: 1,
  });

  it("learns by default and feeds notes into the prompt", () => {
    const team = learnFromMessage(base(), message("please don't reformat files I didn't touch"));
    expect(team.profileNotes).toHaveLength(1);
    const out = runSparky(team, "alice", "@Sparky summarize");
    if (out.kind === "model") expect(out.systemPrompt).toContain("@bob");
  });

  it("learns nothing from members who opted out, or when the feature is off", () => {
    const optedOut = withMember(createTeam({ name: "T", ownerUsername: "alice" }), "dave", {
      learnProfile: false,
    });
    expect(
      learnFromMessage(optedOut, message("I hate long PR descriptions", "dave")).profileNotes,
    ).toHaveLength(0);
    const off = {
      ...base(),
      features: base().features.map((f) =>
        f.id === BUILTIN_FEATURE_IDS.learnProfiles ? { ...f, enabled: false } : f,
      ),
    };
    expect(learnFromMessage(off, message("I hate long PR descriptions")).profileNotes).toHaveLength(
      0,
    );
  });

  it("never learns from @Sparky's own messages and de-duplicates", () => {
    const sparky = { id: "m", author: { kind: "sparky" as const }, text: "I hate x", createdAt: 1 };
    expect(learnFromMessage(base(), sparky).profileNotes).toHaveLength(0);
    const once = learnFromMessage(base(), message("I prefer small commits"));
    expect(learnFromMessage(once, message("I prefer small commits")).profileNotes).toHaveLength(1);
  });
});

describe("subscriptions", () => {
  const sub = (owner: string) => ({
    id: "s1",
    provider: "ChatGPT" as const,
    plan: "Pro",
    ownerUsername: owner,
    enabled: true,
  });

  it("only uses another member's subscription when they shared it and the requester accepts", () => {
    const team = {
      ...withMember(base(), "erin", { shareSubscription: true }),
      subscriptions: [sub("erin")],
    };
    expect(pickSubscription(team, "bob")?.ownerUsername).toBe("erin");
    const declined = {
      ...team,
      members: team.members.map((m) =>
        m.username === "bob" ? { ...m, consent: { ...m.consent, useTeamSubscriptions: false } } : m,
      ),
    };
    expect(pickSubscription(declined, "bob")).toBeNull();
    const notShared = {
      ...team,
      members: team.members.map((m) =>
        m.username === "erin" ? { ...m, consent: { ...m.consent, shareSubscription: false } } : m,
      ),
    };
    expect(pickSubscription(notShared, "bob")).toBeNull();
  });
});

describe("profile privacy", () => {
  it("shows learned notes only to the member they describe", () => {
    const team = learnFromMessage(base(), {
      id: "m1",
      author: { kind: "member", username: "bob" },
      text: "I prefer small commits",
      createdAt: 1,
    });
    const own = runSparky(team, "bob", "@Sparky what do you know about me");
    expect(own.reply).toContain("small commits");
    const other = runSparky(team, "alice", "@Sparky what do you know about @bob");
    expect(other.reply).not.toContain("small commits");
    expect(other.reply).toMatch(/private/);
  });
});
