import {
  BUILTIN_FEATURE_IDS,
  TEAM_MODEL_OPTIONS,
  findMember,
  isFeatureEnabled,
  newId,
  normalizeUsername,
  type ChatMessage,
  type ProfileNote,
  type Team,
  type TeamFeature,
  type TeamThread,
} from "./teamsModel.ts";

/**
 * Draft @Sparky for team chat.
 *
 * This is a deterministic command layer, not the LLM. It handles the actions
 * that change team state (features, thread dispatch, model) so they are
 * auditable and permission-checked in one place. Anything it does not
 * recognise falls through to `kind: "model"` with a ready-to-send system
 * prompt, which is where the team's default model plugs in.
 */

export const SPARKY_MENTION = /(^|\s)@sparky\b/i;

export function mentionsSparky(text: string): boolean {
  return SPARKY_MENTION.test(text);
}

export function stripSparkyMention(text: string): string {
  return text
    .replace(/(^|\s)@sparky\b[,:]?/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractMentions(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(/(?:^|\s)@([a-z0-9][a-z0-9_-]{2,29})\b/gi)) {
    const name = match[1]!.toLowerCase();
    if (name !== "sparky") found.add(name);
  }
  return [...found];
}

export type SparkyOutcome =
  | { readonly kind: "handled"; readonly team: Team; readonly reply: string }
  | {
      readonly kind: "model";
      readonly team: Team;
      readonly systemPrompt: string;
      readonly model: string;
      readonly reply: string;
    };

function canManage(team: Team, username: string): boolean {
  const role = findMember(team, username)?.role;
  return role === "owner" || role === "admin";
}

function findFeature(team: Team, query: string): TeamFeature | undefined {
  const needle = query
    .trim()
    .toLowerCase()
    .replace(/^the\s+/, "")
    .replace(/\s+feature$/, "");
  if (!needle) return undefined;
  return (
    team.features.find((feature) => feature.id === needle) ??
    team.features.find((feature) => feature.name.toLowerCase() === needle) ??
    team.features.find(
      (feature) =>
        feature.name.toLowerCase().includes(needle) ||
        needle.includes(feature.id.replace(/-/g, " ")),
    )
  );
}

export function buildSparkySystemPrompt(team: Team): string {
  const lines: string[] = [
    `You are @Sparky, the assistant for the team "${team.name}". Be concise and practical.`,
  ];
  const custom = team.features.filter((f) => f.kind === "custom" && f.enabled && f.instructions);
  if (custom.length > 0) {
    lines.push("", "Team playbook (follow these):");
    for (const feature of custom) lines.push(`- ${feature.name}: ${feature.instructions}`);
  }
  if (isFeatureEnabled(team, BUILTIN_FEATURE_IDS.projectContext) && team.projects.length > 0) {
    lines.push(
      "",
      "Team projects:",
      ...team.projects.map((project) => `- github.com/${project.repo}`),
    );
  }
  // Notes reach the prompt only when the team has opted in. They still go to the
  // requester's own model provider when a reply runs on their machine.
  if (team.shareNotesWithReplies && isFeatureEnabled(team, BUILTIN_FEATURE_IDS.learnProfiles)) {
    const visible = team.profileNotes.filter(
      (note) => findMember(team, note.username)?.consent.learnProfile,
    );
    if (visible.length > 0) {
      lines.push("", "What you know about how members work (do not repeat these mistakes):");
      for (const note of visible) lines.push(`- @${note.username}: ${note.text}`);
    }
  }
  return lines.join("\n");
}

const HELP_TEXT = [
  "Here is what I can do in this team:",
  "- `@Sparky start a thread for @alice @bob <title>` — queue a thread on members' machines (only members who allowed it)",
  "- `@Sparky add feature <name>: <instructions>` — teach me a new behaviour (admins)",
  "- `@Sparky disable <feature>` / `enable <feature>` / `remove feature <name>` (admins)",
  "- `@Sparky use model <id>` — set the team's default model (admins)",
  "- `@Sparky what do you know about me` — show what I've learned about you (private to you)",
].join("\n");

export function runSparky(team: Team, author: string, text: string): SparkyOutcome {
  const me = normalizeUsername(author);
  const command = stripSparkyMention(text);
  const lower = command.toLowerCase();

  if (lower === "" || lower === "help" || lower === "?") {
    return { kind: "handled", team, reply: HELP_TEXT };
  }

  // --- add feature: "add feature <name>: <instructions>" / "add a feature <name> that <instructions>"
  const add = command.match(/^add (?:a |new )?feature\s+(.+?)\s*(?::|\bthat\b|\bto\b|-)\s+(.+)$/i);
  if (add) {
    if (!canManage(team, me)) {
      return { kind: "handled", team, reply: "Only team owners and admins can change features." };
    }
    const name = add[1]!.trim();
    const instructions = add[2]!.trim();
    const existing = findFeature(team, name);
    if (existing && existing.kind === "builtin") {
      return {
        kind: "handled",
        team,
        reply: `\`${existing.name}\` is built in. You can enable or disable it, but not redefine it.`,
      };
    }
    const feature: TeamFeature = {
      id: existing?.id ?? newId("feat"),
      name,
      description: instructions,
      instructions,
      enabled: true,
      kind: "custom",
      addedBy: me,
    };
    const features = existing
      ? team.features.map((f) => (f.id === existing.id ? feature : f))
      : [...team.features, feature];
    return {
      kind: "handled",
      team: { ...team, features },
      reply: `${existing ? "Updated" : "Added"} feature **${name}**. It is on now — no Sparky update needed. Say \`@Sparky disable ${name}\` to turn it off.`,
    };
  }

  // --- enable / disable / remove
  const toggle = command.match(/^(enable|disable|turn on|turn off|remove)\s+(?:feature\s+)?(.+)$/i);
  if (toggle) {
    if (!canManage(team, me)) {
      return { kind: "handled", team, reply: "Only team owners and admins can change features." };
    }
    const verb = toggle[1]!.toLowerCase();
    const feature = findFeature(team, toggle[2]!);
    if (!feature) {
      return {
        kind: "handled",
        team,
        reply: `I couldn't find a feature called "${toggle[2]!.trim()}". Features: ${team.features.map((f) => f.name).join(", ")}.`,
      };
    }
    if (verb === "remove") {
      if (feature.kind === "builtin") {
        return {
          kind: "handled",
          team,
          reply: `\`${feature.name}\` is built in, so I can only disable it.`,
        };
      }
      return {
        kind: "handled",
        team: { ...team, features: team.features.filter((f) => f.id !== feature.id) },
        reply: `Removed feature **${feature.name}**.`,
      };
    }
    const enabled = verb === "enable" || verb === "turn on";
    return {
      kind: "handled",
      team: {
        ...team,
        features: team.features.map((f) => (f.id === feature.id ? { ...f, enabled } : f)),
      },
      reply: `**${feature.name}** is now ${enabled ? "on" : "off"}.`,
    };
  }

  // --- model
  const model = command.match(
    /^(?:use|set|switch to)\s+(?:the\s+)?(?:default\s+)?model\s+(?:to\s+)?(\S+)$/i,
  );
  if (model) {
    if (!canManage(team, me)) {
      return {
        kind: "handled",
        team,
        reply: "Only team owners and admins can change the team model.",
      };
    }
    const id = model[1]!;
    return {
      kind: "handled",
      team: { ...team, defaultModel: id },
      reply: `Team default model is now \`${id}\`.${
        (TEAM_MODEL_OPTIONS as readonly string[]).includes(id)
          ? ""
          : " (That isn't in the suggested list — check the id.)"
      }`,
    };
  }

  // --- what do you know about @x
  const know = command.match(
    /^(?:what do you know about|profile|show profile(?: for)?)\s+@?([a-z0-9_-]+)\??$/i,
  );
  if (know) {
    const target = know[1]!.toLowerCase() === "me" ? me : normalizeUsername(know[1]!);
    const member = findMember(team, target);
    if (!member) return { kind: "handled", team, reply: `@${target} isn't on this team.` };
    // Learned notes are private to the member they describe.
    if (target !== me) {
      return {
        kind: "handled",
        team,
        reply: `What I learn about someone is private to them, so I can only share it with @${target}. Ask me about yourself.`,
      };
    }
    if (!member.consent.learnProfile) {
      return {
        kind: "handled",
        team,
        reply: `You've opted out of profile learning, so I keep nothing about you.`,
      };
    }
    const notes = team.profileNotes.filter((n) => n.username === target);
    return {
      kind: "handled",
      team,
      reply:
        notes.length === 0
          ? `I haven't learned anything about @${target} yet.`
          : `What I've learned about @${target}:\n${notes.map((n) => `- ${n.text}`).join("\n")}`,
    };
  }

  // --- start a thread
  const start = command.match(
    /^(?:start|create|spin up|open|kick off)\s+(?:a\s+|new\s+)?(?:sparky\s+)?thread\b\s*(.*)$/i,
  );
  if (start) {
    if (!isFeatureEnabled(team, BUILTIN_FEATURE_IDS.threadDispatch)) {
      return { kind: "handled", team, reply: "Thread dispatch is turned off for this team." };
    }
    const rest = start[1]!.trim();
    const requested = extractMentions(rest);
    const targets = requested.length > 0 ? requested : [me];
    const title = rest
      .replace(/(?:^|\s)@[a-z0-9_-]+/gi, " ")
      .replace(/^\s*(?:for|with|to)\s+/i, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!title) {
      return {
        kind: "handled",
        team,
        reply:
          "What should the thread be about? e.g. `@Sparky start a thread for @alice fix the login redirect`.",
      };
    }
    const assignees: Record<string, "queued"> = {};
    const skipped: string[] = [];
    const unknown: string[] = [];
    for (const target of targets) {
      const member = findMember(team, target);
      if (!member) unknown.push(target);
      else if (!member.consent.allowSparkyThreads) skipped.push(target);
      else assignees[target] = "queued";
    }
    const thread: TeamThread = {
      id: newId("thr"),
      title: title.charAt(0).toUpperCase() + title.slice(1),
      prompt: title,
      createdBy: me,
      createdAt: Date.now(),
      assignees,
      skipped,
    };
    const queued = Object.keys(assignees);
    const parts: string[] = [];
    parts.push(
      queued.length > 0
        ? `Queued **${thread.title}** for ${queued.map((u) => `@${u}`).join(", ")}. They'll see it in the team folder and start it on their own machine.`
        : `I created **${thread.title}**, but nobody is set to receive it.`,
    );
    if (skipped.length > 0) {
      parts.push(
        `${skipped.map((u) => `@${u}`).join(", ")} ${skipped.length === 1 ? "hasn't" : "haven't"} allowed @Sparky to create threads on their machine, so I skipped them. They can allow it in Settings → Teams.`,
      );
    }
    if (unknown.length > 0)
      parts.push(`Not on this team: ${unknown.map((u) => `@${u}`).join(", ")}.`);
    return {
      kind: "handled",
      team: { ...team, threads: [thread, ...team.threads] },
      reply: parts.join("\n"),
    };
  }

  // --- anything else goes to the team's model with the team's context
  return {
    kind: "model",
    team,
    model: team.defaultModel,
    systemPrompt: buildSparkySystemPrompt(team),
    reply: `_(draft)_ This would be answered by \`${team.defaultModel}\` with the team playbook, project list and member notes as context. Model calls aren't wired up in this first version; the commands above work today.`,
  };
}

const LEARN_CUES: ReadonlyArray<{ pattern: RegExp; format: (match: RegExpMatchArray) => string }> =
  [
    {
      pattern: /\b(?:i|we) (?:really )?(?:hate|dislike|can't stand)\s+(.{3,80})/i,
      format: (m) => `Dislikes ${m[1]}`,
    },
    {
      pattern: /\b(?:please )?(?:don't|do not|never|stop)\s+(.{3,80})/i,
      format: (m) => `Doesn't want: ${m[0].replace(/^please\s+/i, "")}`,
    },
    {
      pattern: /\b(?:it'?s |that'?s )?(?:annoying|frustrating) (?:when|that)\s+(.{3,80})/i,
      format: (m) => `Gets frustrated when ${m[1]}`,
    },
    { pattern: /\b(?:i|we) (?:always )?prefer\s+(.{3,80})/i, format: (m) => `Prefers ${m[1]}` },
    { pattern: /\bbothers me (?:when|that)\s+(.{3,80})/i, format: (m) => `Bothered when ${m[1]}` },
  ];

/**
 * Learns from a member's message. Respects both the team feature switch and
 * the member's own opt-out. @Sparky's own messages are never learned from.
 */
export function learnFromMessage(team: Team, message: ChatMessage): Team {
  if (message.author.kind !== "member") return team;
  if (!isFeatureEnabled(team, BUILTIN_FEATURE_IDS.learnProfiles)) return team;
  const username = message.author.username;
  if (!findMember(team, username)?.consent.learnProfile) return team;
  const body = stripSparkyMention(message.text);
  for (const cue of LEARN_CUES) {
    const match = body.match(cue.pattern);
    if (!match) continue;
    const text = cue.format(match).replace(/[.!?\s]+$/, "");
    if (
      team.profileNotes.some(
        (n) => n.username === username && n.text.toLowerCase() === text.toLowerCase(),
      )
    ) {
      return team;
    }
    const note: ProfileNote = {
      id: newId("note"),
      username,
      text,
      learnedAt: message.createdAt,
      sourceMessageId: message.id,
    };
    return { ...team, profileNotes: [...team.profileNotes, note] };
  }
  return team;
}
