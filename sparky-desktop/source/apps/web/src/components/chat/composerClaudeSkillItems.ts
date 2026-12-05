import type { ProjectSkill } from "@sparky/contracts";

import type { ComposerCommandItem } from "./ComposerCommandMenu";

export type ClaudeSkillComposerItem = Extract<ComposerCommandItem, { type: "claude-skill" }>;

/**
 * Turns discovered Claude Code skills into `/` menu items. A skill whose name
 * matches a built-in or provider slash command is dropped, so those commands
 * keep their behavior and their menu entry.
 */
export function buildClaudeSkillComposerItems(input: {
  readonly skills: ReadonlyArray<ProjectSkill>;
  readonly reservedCommandNames: ReadonlyArray<string>;
}): ClaudeSkillComposerItem[] {
  const reserved = new Set(input.reservedCommandNames.map((name) => name.toLowerCase()));
  return input.skills
    .filter((skill) => !reserved.has(skill.name.toLowerCase()))
    .map((skill) => ({
      id: `claude-skill:${skill.source}:${skill.name}`,
      type: "claude-skill" as const,
      skill,
      label: `/${skill.name}`,
      description: skill.description ?? "Run Claude skill",
    }));
}
