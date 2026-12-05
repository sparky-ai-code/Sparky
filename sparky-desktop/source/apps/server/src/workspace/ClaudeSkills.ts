// @effect-diagnostics nodeBuiltinImport:off globalDate:off
/**
 * Discovers the Claude Code skills a user can invoke with a leading slash.
 *
 * Sources, highest precedence first (a name found in an earlier source hides
 * the same name in later ones):
 *   1. personal: ~/.claude/skills/<name>/SKILL.md
 *   2. project:  <cwd>/.claude/skills/<name>/SKILL.md
 *   3. plugin:   <installPath>/skills/<name>/SKILL.md for enabled plugins,
 *                named `<plugin>:<name>` like Claude Code does, so they never
 *                collide with unprefixed names.
 *
 * Skills whose frontmatter sets `user-invocable: false` are model-only and are
 * dropped. `disable-model-invocation: true` is the opposite (user-only) and is
 * kept. Precedence is applied before the user-invocable filter, so a hidden
 * personal skill also hides a same-named project skill, as Claude Code does.
 */
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import type { ProjectSkill, ProjectSkillSource } from "@sparky/contracts";
import { parseYamlText } from "@sparky/shared/schemaYaml";

const SKILL_FILE_NAME = "SKILL.md";
const CACHE_TTL_MS = 10_000;

export interface SkillCandidate {
  readonly name: string;
  readonly description?: string | undefined;
  readonly source: ProjectSkillSource;
  readonly userInvocable: boolean;
}

export interface ParsedSkillFrontmatter {
  readonly name?: string | undefined;
  readonly description?: string | undefined;
  readonly userInvocable: boolean;
}

const SOURCE_PRECEDENCE: Readonly<Record<ProjectSkillSource, number>> = {
  personal: 0,
  project: 1,
  plugin: 2,
};

function trimmedString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** Reads the YAML frontmatter of a SKILL.md. Missing or invalid frontmatter yields a visible skill. */
export function parseSkillFrontmatter(content: string): ParsedSkillFrontmatter {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/u.exec(content.replace(/^﻿/u, ""));
  if (!match) {
    return { userInvocable: true };
  }
  let data: unknown;
  try {
    data = parseYamlText(match[1] ?? "");
  } catch {
    return { userInvocable: true };
  }
  const record = asRecord(data);
  if (!record) {
    return { userInvocable: true };
  }
  const userInvocable = record["user-invocable"];
  return {
    name: trimmedString(record.name),
    description: trimmedString(record.description),
    userInvocable: userInvocable !== false && userInvocable !== "false",
  };
}

/**
 * Applies source precedence and the user-invocable filter. Output is sorted by
 * name, and each name appears once.
 */
export function selectSlashSkills(candidates: ReadonlyArray<SkillCandidate>): ProjectSkill[] {
  const winners = new Map<string, SkillCandidate>();
  const bySource = [...candidates].toSorted(
    (left, right) => SOURCE_PRECEDENCE[left.source] - SOURCE_PRECEDENCE[right.source],
  );
  for (const candidate of bySource) {
    if (!winners.has(candidate.name)) {
      winners.set(candidate.name, candidate);
    }
  }
  return [...winners.values()]
    .filter((candidate) => candidate.userInvocable)
    .map((candidate) => ({
      name: candidate.name,
      source: candidate.source,
      ...(candidate.description ? { description: candidate.description } : {}),
    }))
    .toSorted((left, right) => left.name.localeCompare(right.name));
}

async function readJsonFile(filePath: string): Promise<unknown> {
  try {
    return JSON.parse(await NodeFSP.readFile(filePath, "utf8")) as unknown;
  } catch {
    return undefined;
  }
}

/** Reads `<root>/<name>/SKILL.md` for every child directory, in name order. */
async function readSkillDirectory(
  root: string,
  source: ProjectSkillSource,
  namePrefix?: string,
): Promise<SkillCandidate[]> {
  let entries: Array<{ name: string }>;
  try {
    entries = await NodeFSP.readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const candidates: SkillCandidate[] = [];
  for (const entry of entries.toSorted((left, right) => left.name.localeCompare(right.name))) {
    if (entry.name.startsWith(".")) continue;
    let content: string;
    try {
      content = await NodeFSP.readFile(NodePath.join(root, entry.name, SKILL_FILE_NAME), "utf8");
    } catch {
      continue;
    }
    const parsed = parseSkillFrontmatter(content);
    const baseName = parsed.name ?? entry.name;
    candidates.push({
      name: namePrefix ? `${namePrefix}:${baseName}` : baseName,
      description: parsed.description,
      source,
      userInvocable: parsed.userInvocable,
    });
  }
  return candidates;
}

/** Skills from installed plugins that are enabled in any settings file. */
async function readPluginSkillCandidates(
  claudeDir: string,
  cwd: string,
): Promise<SkillCandidate[]> {
  const installed = asRecord(
    asRecord(await readJsonFile(NodePath.join(claudeDir, "plugins", "installed_plugins.json")))
      ?.plugins,
  );
  if (!installed) return [];

  // Later sources override earlier ones: user, then project, then local.
  const settingsFiles = await Promise.all(
    [
      NodePath.join(claudeDir, "settings.json"),
      NodePath.join(cwd, ".claude", "settings.json"),
      NodePath.join(cwd, ".claude", "settings.local.json"),
    ].map(readJsonFile),
  );
  const isEnabled = (pluginId: string): boolean => {
    let enabled = true;
    for (const settings of settingsFiles) {
      const value = asRecord(asRecord(settings)?.enabledPlugins)?.[pluginId];
      if (typeof value === "boolean") enabled = value;
    }
    return enabled;
  };

  const candidates: SkillCandidate[] = [];
  for (const [pluginId, installs] of Object.entries(installed)) {
    if (!Array.isArray(installs) || !isEnabled(pluginId)) continue;
    const pluginName = pluginId.split("@")[0] ?? pluginId;
    for (const install of installs) {
      const installPath = asRecord(install)?.installPath;
      if (typeof installPath !== "string" || installPath.length === 0) continue;
      candidates.push(
        ...(await readSkillDirectory(NodePath.join(installPath, "skills"), "plugin", pluginName)),
      );
    }
  }
  return candidates;
}

/** Uncached discovery. Unreadable locations contribute nothing instead of failing. */
export async function discoverClaudeSkills(input: {
  readonly cwd: string;
  readonly homeDir: string;
}): Promise<ProjectSkill[]> {
  const claudeDir = NodePath.join(input.homeDir, ".claude");
  const [personal, project, plugin] = await Promise.all([
    readSkillDirectory(NodePath.join(claudeDir, "skills"), "personal"),
    readSkillDirectory(NodePath.join(input.cwd, ".claude", "skills"), "project"),
    readPluginSkillCandidates(claudeDir, input.cwd),
  ]);
  return selectSlashSkills([...personal, ...project, ...plugin]);
}

const cache = new Map<
  string,
  { readonly expiresAt: number; readonly result: Promise<ProjectSkill[]> }
>();

/**
 * Cached discovery for the `projects.listSkills` RPC. Results are reused for
 * CACHE_TTL_MS per workspace, so reopening the `/` menu does not rescan disk.
 */
export function listClaudeSkills(cwd: string): Promise<ProjectSkill[]> {
  const homeDir = NodeOS.homedir();
  const key = `${homeDir}\u0000${cwd}`;
  const now = Date.now();
  const cached = cache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.result;
  }
  const result = discoverClaudeSkills({ cwd, homeDir }).catch(() => []);
  cache.set(key, { expiresAt: now + CACHE_TTL_MS, result });
  return result;
}
