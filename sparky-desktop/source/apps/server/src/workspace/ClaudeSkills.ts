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

import * as Effect from "effect/Effect";

import type { ProjectSkill, ProjectSkillSource } from "@sparky/contracts";
import { parseYamlText } from "@sparky/shared/schemaYaml";

import type * as WorkspacePathsModule from "./WorkspacePaths.ts";

const SKILL_FILE_NAME = "SKILL.md";
const SKILL_READ_CONCURRENCY = 4;
const CACHE_TTL_MS = 10_000;
const CACHE_MAX_ENTRIES = 50;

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

const readSkillText = (filename: string): Promise<string> => NodeFSP.readFile(filename, "utf8");

/** Reads skill metadata in directory-name order with bounded overlapping file reads. */
export async function readSkillDirectory(
  root: string,
  source: ProjectSkillSource,
  namePrefix?: string,
  read = readSkillText,
): Promise<SkillCandidate[]> {
  let entries: Array<{ name: string }>;
  try {
    entries = await NodeFSP.readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const readCandidate = async (entry: { name: string }): Promise<SkillCandidate | null> => {
    let content: string;
    try {
      content = await read(NodePath.join(root, entry.name, SKILL_FILE_NAME));
    } catch {
      return null;
    }
    const parsed = parseSkillFrontmatter(content);
    const baseName = parsed.name ?? entry.name;
    return {
      name: namePrefix ? `${namePrefix}:${baseName}` : baseName,
      description: parsed.description,
      source,
      userInvocable: parsed.userInvocable,
    };
  };

  if (entries.length === 1) {
    const entry = entries[0]!;
    if (entry.name.startsWith(".")) return [];
    const candidate = await readCandidate(entry);
    return candidate === null ? [] : [candidate];
  }

  const ordered = entries
    .filter((entry) => !entry.name.startsWith("."))
    .sort((left, right) => left.name.localeCompare(right.name));
  const candidates: SkillCandidate[] = [];
  for (let index = 0; index < ordered.length; index += SKILL_READ_CONCURRENCY) {
    // Promise.all returns in input order even when reads finish out of order.
    // This preserves which same-name candidate from this source wins.
    const batch = await Promise.all(
      ordered.slice(index, index + SKILL_READ_CONCURRENCY).map(readCandidate),
    );
    for (const candidate of batch) {
      if (candidate !== null) candidates.push(candidate);
    }
  }
  return candidates;
}

/**
 * Skills from installed plugins. A plugin counts as enabled only when its
 * effective `enabledPlugins` entry is explicitly `true`: later settings files
 * override earlier ones, and a plugin with no entry at all is skipped.
 */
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
    let enabled = false;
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

export interface SkillListCacheOptions {
  readonly ttlMs: number;
  readonly maxEntries: number;
  readonly now: () => number;
}

export interface SkillListCache<T> {
  /** Returns the live entry for `key`, or undefined when missing or expired. */
  readonly get: (key: string) => T | undefined;
  /**
   * Stores `value` for `key`. Every write first evicts expired entries, then
   * drops the oldest-inserted entries until the map is within `maxEntries`.
   */
  readonly set: (key: string, value: T) => void;
  readonly size: () => number;
}

/**
 * Small TTL cache with a size cap. The clock is injected so tests can advance
 * time without waiting.
 */
export function createSkillListCache<T>(options: SkillListCacheOptions): SkillListCache<T> {
  const entries = new Map<string, { readonly expiresAt: number; readonly value: T }>();
  return {
    get(key) {
      const entry = entries.get(key);
      if (!entry) return undefined;
      if (entry.expiresAt <= options.now()) {
        entries.delete(key);
        return undefined;
      }
      return entry.value;
    },
    set(key, value) {
      const now = options.now();
      for (const [entryKey, entry] of entries) {
        if (entry.expiresAt <= now) entries.delete(entryKey);
      }
      // Re-inserting moves the key to the end, so it is evicted last.
      entries.delete(key);
      entries.set(key, { expiresAt: now + options.ttlMs, value });
      while (entries.size > options.maxEntries) {
        const oldest = entries.keys().next();
        if (oldest.done) break;
        entries.delete(oldest.value);
      }
    },
    size() {
      return entries.size;
    },
  };
}

const skillCache = createSkillListCache<Promise<ProjectSkill[]>>({
  ttlMs: CACHE_TTL_MS,
  maxEntries: CACHE_MAX_ENTRIES,
  now: () => Date.now(),
});

/**
 * Cached discovery for the `projects.listSkills` RPC. Results are reused for
 * CACHE_TTL_MS per workspace, so reopening the `/` menu does not rescan disk.
 * Callers must pass a root already validated by WorkspacePaths; use
 * `listWorkspaceClaudeSkills` for raw client input.
 */
export function listClaudeSkills(cwd: string): Promise<ProjectSkill[]> {
  const homeDir = NodeOS.homedir();
  const key = `${homeDir}\u0000${cwd}`;
  const cached = skillCache.get(key);
  if (cached) {
    return cached;
  }
  const result = discoverClaudeSkills({ cwd, homeDir }).catch(() => []);
  skillCache.set(key, result);
  return result;
}

/**
 * The `projects.listSkills` RPC body. Resolves the raw client cwd through the
 * same WorkspacePaths check the other workspace RPCs use, so only real
 * workspace directories are scanned. An invalid root yields no skills.
 */
export const listWorkspaceClaudeSkills = Effect.fn("listWorkspaceClaudeSkills")(function* (
  workspacePaths: WorkspacePathsModule.WorkspacePaths["Service"],
  cwd: string,
) {
  const root = yield* workspacePaths
    .normalizeWorkspaceRoot(cwd)
    .pipe(Effect.orElseSucceed((): string | undefined => undefined));
  if (root === undefined) return [] as ProjectSkill[];
  return yield* Effect.promise(() => listClaudeSkills(root));
});
