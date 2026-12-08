import { describe, expect, it } from "vite-plus/test";

import type { ProjectSkill } from "@sparky/contracts";

import { buildClaudeSkillComposerItems } from "./composerClaudeSkillItems";
import type { ComposerCommandItem } from "./ComposerCommandMenu";
import { searchSlashCommandItems } from "./composerSlashCommandSearch";

const skills: ReadonlyArray<ProjectSkill> = [
  { name: "code-review", source: "personal", description: "Review the diff" },
  { name: "plan", source: "plugin", description: "A plugin skill named like a built-in" },
  { name: "acme:lint", source: "plugin" },
];

describe("buildClaudeSkillComposerItems", () => {
  it("creates slash menu items labeled with the leading slash", () => {
    const items = buildClaudeSkillComposerItems({ skills, reservedCommandNames: [] });
    // "plan" is a built-in name, so it is reserved even with no provider list.
    expect(items.map((item) => item.label)).toEqual(["/code-review", "/acme:lint"]);
    expect(items[0]).toMatchObject({
      type: "claude-skill",
      description: "Review the diff",
      skill: { name: "code-review", source: "personal" },
    });
    expect(items[1]?.description).toBe("Run Claude skill");
  });

  it("drops a skill whose name matches a built-in or provider command", () => {
    const items = buildClaudeSkillComposerItems({
      skills,
      reservedCommandNames: ["model", "plan", "default"],
    });
    expect(items.map((item) => item.skill.name)).toEqual(["code-review", "acme:lint"]);
  });

  it("reserves provider-sourced command names passed in reservedCommandNames", () => {
    // "review-pr" is not a Sparky built-in, so only the provider list can reserve it.
    const items = buildClaudeSkillComposerItems({
      skills: [
        { name: "review-pr", source: "personal", description: "Provider command clash" },
        { name: "release-notes", source: "project" },
      ],
      reservedCommandNames: ["review-pr"],
    });
    expect(items.map((item) => item.skill.name)).toEqual(["release-notes"]);
  });

  it("matches reserved names exactly, because command names are case-sensitive", () => {
    const items = buildClaudeSkillComposerItems({
      skills: [
        { name: "Plan", source: "project" },
        { name: "plan", source: "project" },
      ],
      reservedCommandNames: ["plan"],
    });
    expect(items.map((item) => item.skill.name)).toEqual(["Plan"]);
  });

  it("always reserves built-in names such as /compact, even without a provider list", () => {
    const items = buildClaudeSkillComposerItems({
      skills: [
        { name: "compact", source: "personal" },
        { name: "model", source: "personal" },
      ],
      reservedCommandNames: [],
    });
    expect(items).toEqual([]);
  });
});

describe("slash menu with built-in commands and Claude skills", () => {
  const builtIns: ReadonlyArray<ComposerCommandItem> = [
    {
      id: "slash:plan",
      type: "slash-command",
      command: "plan",
      label: "/plan",
      description: "Switch this thread into plan mode",
    },
    {
      id: "slash:model",
      type: "slash-command",
      command: "model",
      label: "/model",
      description: "Switch response model for this thread",
    },
  ];

  const menuItemsFor = (query: string) => {
    const reservedCommandNames = builtIns.flatMap((item) =>
      item.type === "slash-command" ? [item.command] : [],
    );
    const skillItems = buildClaudeSkillComposerItems({ skills, reservedCommandNames });
    const all = [...builtIns, ...skillItems] as Array<
      Extract<ComposerCommandItem, { type: "slash-command" | "claude-skill" }>
    >;
    return query ? searchSlashCommandItems(all, query) : all;
  };

  it("keeps built-in commands in the menu and ranks them first on a name clash", () => {
    const results = menuItemsFor("plan");
    expect(results.map((item) => item.id)).toContain("slash:plan");
    expect(results.find((item) => item.label === "/plan")?.type).toBe("slash-command");
    expect(results.some((item) => item.type === "claude-skill" && item.skill.name === "plan")).toBe(
      false,
    );
    expect(results[0]?.id).toBe("slash:plan");
  });

  it("shows Claude skills alongside built-in commands for a shared query", () => {
    const names = menuItemsFor("review").map((item) => item.label);
    expect(names).toEqual(["/code-review"]);
  });

  it("lists everything when the query is empty", () => {
    expect(menuItemsFor("").map((item) => item.label)).toEqual([
      "/plan",
      "/model",
      "/code-review",
      "/acme:lint",
    ]);
  });
});
