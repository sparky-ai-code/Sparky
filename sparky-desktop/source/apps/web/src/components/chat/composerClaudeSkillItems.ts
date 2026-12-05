import type { ProjectSkill } from "@sparky/contracts";

import type { ComposerCommandItem } from "./ComposerCommandMenu";

export type ClaudeSkillComposerItem = Extract<ComposerCommandItem, { type: "claude-skill" }>;

/**
 * Built-in Sparky slash commands that always reserve their names, whatever the
 * selected provider reports. Keep in sync with the built-in list in ChatComposer.
 */
export const BUILT_IN_SLASH_COMMAND_NAMES: ReadonlyArray<string> = [
  "model",
  "plan",
  "default",
  "compact",
];

/**
 * Turns discovered Claude Code skills into `/` menu items. A skill whose name
 * matches a built-in or provider slash command is dropped, so those commands
 * keep their behavior and their menu entry. Matching is exact, because Claude
 * Code command names are case-sensitive.
 */
export function buildClaudeSkillComposerItems(input: {
  readonly skills: ReadonlyArray<ProjectSkill>;
  readonly reservedCommandNames: ReadonlyArray<string>;
}): ClaudeSkillComposerItem[] {
  const reserved = new Set([...BUILT_IN_SLASH_COMMAND_NAMES, ...input.reservedCommandNames]);
  return input.skills
    .filter((skill) => !reserved.has(skill.name))
    .map((skill) => ({
      id: `claude-skill:${skill.source}:${skill.name}`,
      type: "claude-skill" as const,
      skill,
      label: `/${skill.name}`,
      description: skill.description ?? "Run Claude skill",
    }));
}
