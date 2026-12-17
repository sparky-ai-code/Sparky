// @effect-diagnostics nodeBuiltinImport:off
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import {
  createSkillListCache,
  discoverClaudeSkills,
  listWorkspaceClaudeSkills,
  parseSkillFrontmatter,
  readSkillDirectory,
  selectSlashSkills,
  type SkillCandidate,
} from "./ClaudeSkills.ts";
import * as WorkspacePaths from "./WorkspacePaths.ts";

const candidate = (overrides: Partial<SkillCandidate> & { name: string }): SkillCandidate => ({
  source: "personal",
  userInvocable: true,
  ...overrides,
});

describe("parseSkillFrontmatter", () => {
  it("reads name, description, and user-invocable from frontmatter", () => {
    expect(
      parseSkillFrontmatter(
        [
          "---",
          "name: review",
          "description: Review a diff",
          "user-invocable: true",
          "---",
          "Body",
        ].join("\n"),
      ),
    ).toEqual({ name: "review", description: "Review a diff", userInvocable: true });
  });

  it("marks skills with user-invocable: false as model-only", () => {
    const parsed = parseSkillFrontmatter("---\nname: internal\nuser-invocable: false\n---\n");
    expect(parsed.userInvocable).toBe(false);
  });

  it("keeps disable-model-invocation skills, which are user-only and should still show", () => {
    const parsed = parseSkillFrontmatter(
      "---\nname: classic\ndescription: Opt-in\ndisable-model-invocation: true\n---\n",
    );
    expect(parsed.userInvocable).toBe(true);
  });

  it("reads folded multi-line descriptions", () => {
    const parsed = parseSkillFrontmatter(
      "---\nname: clerk\ndescription: >-\n  First line\n  second line\n---\n",
    );
    expect(parsed.description).toBe("First line second line");
  });

  it("treats missing or invalid frontmatter as a visible skill with no metadata", () => {
    expect(parseSkillFrontmatter("# Just a body")).toEqual({ userInvocable: true });
    expect(parseSkillFrontmatter("---\nname: [unclosed\n---\n")).toEqual({ userInvocable: true });
  });
});

describe("selectSlashSkills", () => {
  it("lets personal skills win over project and plugin skills with the same name", () => {
    const skills = selectSlashSkills([
      candidate({ name: "deploy", source: "plugin", description: "plugin" }),
      candidate({ name: "deploy", source: "project", description: "project" }),
      candidate({ name: "deploy", source: "personal", description: "personal" }),
    ]);
    expect(skills).toEqual([{ name: "deploy", source: "personal", description: "personal" }]);
  });

  it("applies precedence before the user-invocable filter", () => {
    // A hidden personal skill still hides a project skill with the same name.
    const skills = selectSlashSkills([
      candidate({ name: "notes", source: "personal", userInvocable: false }),
      candidate({ name: "notes", source: "project" }),
    ]);
    expect(skills).toEqual([]);
  });

  it("drops model-only skills and sorts the rest by name", () => {
    const skills = selectSlashSkills([
      candidate({ name: "zeta" }),
      candidate({ name: "hidden", userInvocable: false }),
      candidate({ name: "alpha", description: "First" }),
    ]);
    expect(skills).toEqual([
      { name: "alpha", source: "personal", description: "First" },
      { name: "zeta", source: "personal" },
    ]);
  });
});

describe("discoverClaudeSkills", () => {
  let root: string;
  let homeDir: string;
  let cwd: string;

  const writeSkill = async (dir: string, name: string, frontmatter: string) => {
    const skillDir = NodePath.join(dir, name);
    await NodeFSP.mkdir(skillDir, { recursive: true });
    await NodeFSP.writeFile(
      NodePath.join(skillDir, "SKILL.md"),
      `---\n${frontmatter}\n---\n\nBody\n`,
    );
  };

  beforeEach(async () => {
    root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "claude-skills-"));
    homeDir = NodePath.join(root, "home");
    cwd = NodePath.join(root, "workspace");
    await NodeFSP.mkdir(cwd, { recursive: true });
  });

  afterEach(async () => {
    await NodeFSP.rm(root, { recursive: true, force: true });
  });

  it("keeps name order and skips unreadable files with at most four reads in flight", async () => {
    const dir = NodePath.join(cwd, ".claude", "skills");
    for (const entry of ["g-late", "f-five", "e-four", "c-three", "b-fast", "a-slow", ".hidden"]) {
      await writeSkill(
        dir,
        entry,
        `name: ${entry === "a-slow" || entry === "b-fast" ? "same" : entry}\ndescription: ${entry}`,
      );
    }
    await NodeFSP.mkdir(NodePath.join(dir, "d-missing"));
    let releaseFast!: () => void;
    const fastRead = new Promise<void>((resolve) => {
      releaseFast = resolve;
    });
    let inFlight = 0;
    let peak = 0;
    const completed: string[] = [];
    const started: string[] = [];

    const candidates = await readSkillDirectory(dir, "project", undefined, async (filename) => {
      const name = NodePath.basename(NodePath.dirname(filename));
      started.push(name);
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      try {
        if (name === "a-slow") await fastRead;
        const content = await NodeFSP.readFile(filename, "utf8");
        completed.push(name);
        if (name === "b-fast") releaseFast();
        return content;
      } finally {
        inFlight -= 1;
      }
    });

    expect(peak).toBe(4);
    expect(completed.indexOf("b-fast")).toBeLessThan(completed.indexOf("a-slow"));
    expect(started).not.toContain(".hidden");
    expect(candidates.map((candidate) => candidate.description)).toEqual([
      "a-slow",
      "b-fast",
      "c-three",
      "e-four",
      "f-five",
      "g-late",
    ]);
    expect(selectSlashSkills(candidates).find((skill) => skill.name === "same")?.description).toBe(
      "a-slow",
    );
    expect(inFlight).toBe(0);
  });

  it("discovers personal, project, and enabled plugin skills with the right names", async () => {
    await writeSkill(
      NodePath.join(homeDir, ".claude", "skills"),
      "review",
      "name: review\ndescription: Personal review",
    );
    await writeSkill(NodePath.join(cwd, ".claude", "skills"), "ship", "description: Project ship");
    await writeSkill(
      NodePath.join(cwd, ".claude", "skills"),
      "review",
      "description: Project review",
    );

    const pluginInstall = NodePath.join(root, "plugin-cache", "acme");
    await writeSkill(NodePath.join(pluginInstall, "skills"), "lint", "description: Plugin lint");
    await writeSkill(NodePath.join(pluginInstall, "skills"), "quiet", "user-invocable: false");
    await NodeFSP.mkdir(NodePath.join(homeDir, ".claude", "plugins"), { recursive: true });
    await NodeFSP.writeFile(
      NodePath.join(homeDir, ".claude", "plugins", "installed_plugins.json"),
      JSON.stringify({
        version: 2,
        plugins: { "acme@market": [{ scope: "user", installPath: pluginInstall }] },
      }),
    );
    await NodeFSP.writeFile(
      NodePath.join(homeDir, ".claude", "settings.json"),
      JSON.stringify({ enabledPlugins: { "acme@market": true } }),
    );

    const skills = await discoverClaudeSkills({ cwd, homeDir });

    expect(skills).toEqual([
      { name: "acme:lint", source: "plugin", description: "Plugin lint" },
      { name: "review", source: "personal", description: "Personal review" },
      { name: "ship", source: "project", description: "Project ship" },
    ]);
  });

  it("skips plugins disabled in settings, with project settings overriding user settings", async () => {
    const pluginInstall = NodePath.join(root, "plugin-cache", "beta");
    await writeSkill(NodePath.join(pluginInstall, "skills"), "run", "description: Beta run");
    await NodeFSP.mkdir(NodePath.join(homeDir, ".claude", "plugins"), { recursive: true });
    await NodeFSP.writeFile(
      NodePath.join(homeDir, ".claude", "plugins", "installed_plugins.json"),
      JSON.stringify({ plugins: { "beta@market": [{ installPath: pluginInstall }] } }),
    );
    await NodeFSP.writeFile(
      NodePath.join(homeDir, ".claude", "settings.json"),
      JSON.stringify({ enabledPlugins: { "beta@market": true } }),
    );
    await NodeFSP.mkdir(NodePath.join(cwd, ".claude"), { recursive: true });
    await NodeFSP.writeFile(
      NodePath.join(cwd, ".claude", "settings.json"),
      JSON.stringify({ enabledPlugins: { "beta@market": false } }),
    );

    expect(await discoverClaudeSkills({ cwd, homeDir })).toEqual([]);
  });

  it("skips a plugin that has no enabledPlugins entry, since only explicit true enables it", async () => {
    const pluginInstall = NodePath.join(root, "plugin-cache", "gamma");
    await writeSkill(NodePath.join(pluginInstall, "skills"), "go", "description: Gamma go");
    await NodeFSP.mkdir(NodePath.join(homeDir, ".claude", "plugins"), { recursive: true });
    await NodeFSP.writeFile(
      NodePath.join(homeDir, ".claude", "plugins", "installed_plugins.json"),
      JSON.stringify({ plugins: { "gamma@market": [{ installPath: pluginInstall }] } }),
    );
    // No settings file mentions gamma@market at all.
    expect(await discoverClaudeSkills({ cwd, homeDir })).toEqual([]);
  });

  it("lets a project settings entry of true enable a plugin the user settings never mention", async () => {
    const pluginInstall = NodePath.join(root, "plugin-cache", "delta");
    await writeSkill(NodePath.join(pluginInstall, "skills"), "fly", "description: Delta fly");
    await NodeFSP.mkdir(NodePath.join(homeDir, ".claude", "plugins"), { recursive: true });
    await NodeFSP.writeFile(
      NodePath.join(homeDir, ".claude", "plugins", "installed_plugins.json"),
      JSON.stringify({ plugins: { "delta@market": [{ installPath: pluginInstall }] } }),
    );
    await NodeFSP.mkdir(NodePath.join(cwd, ".claude"), { recursive: true });
    await NodeFSP.writeFile(
      NodePath.join(cwd, ".claude", "settings.json"),
      JSON.stringify({ enabledPlugins: { "delta@market": true } }),
    );
    expect(await discoverClaudeSkills({ cwd, homeDir })).toEqual([
      { name: "delta:fly", source: "plugin", description: "Delta fly" },
    ]);
  });

  it("skips a plugin that has no enabledPlugins entry, since only explicit true enables it", async () => {
    const pluginInstall = NodePath.join(root, "plugin-cache", "gamma");
    await writeSkill(NodePath.join(pluginInstall, "skills"), "go", "description: Gamma go");
    await NodeFSP.mkdir(NodePath.join(homeDir, ".claude", "plugins"), { recursive: true });
    await NodeFSP.writeFile(
      NodePath.join(homeDir, ".claude", "plugins", "installed_plugins.json"),
      JSON.stringify({ plugins: { "gamma@market": [{ installPath: pluginInstall }] } }),
    );
    // No settings file mentions gamma@market at all.
    expect(await discoverClaudeSkills({ cwd, homeDir })).toEqual([]);
  });

  it("enables a plugin when only the project settings set it to true", async () => {
    const pluginInstall = NodePath.join(root, "plugin-cache", "delta");
    await writeSkill(NodePath.join(pluginInstall, "skills"), "fly", "description: Delta fly");
    await NodeFSP.mkdir(NodePath.join(homeDir, ".claude", "plugins"), { recursive: true });
    await NodeFSP.writeFile(
      NodePath.join(homeDir, ".claude", "plugins", "installed_plugins.json"),
      JSON.stringify({ plugins: { "delta@market": [{ installPath: pluginInstall }] } }),
    );
    await NodeFSP.mkdir(NodePath.join(cwd, ".claude"), { recursive: true });
    await NodeFSP.writeFile(
      NodePath.join(cwd, ".claude", "settings.json"),
      JSON.stringify({ enabledPlugins: { "delta@market": true } }),
    );
    expect(await discoverClaudeSkills({ cwd, homeDir })).toEqual([
      { name: "delta:fly", source: "plugin", description: "Delta fly" },
    ]);
  });

  it("returns an empty list when no skill locations exist", async () => {
    expect(await discoverClaudeSkills({ cwd, homeDir })).toEqual([]);
  });
});

describe("createSkillListCache", () => {
  const makeClock = () => {
    let now = 0;
    return {
      now: () => now,
      advance: (ms: number) => {
        now += ms;
      },
    };
  };

  it("returns a value until its TTL elapses, then treats it as missing", () => {
    const clock = makeClock();
    const cache = createSkillListCache<string>({ ttlMs: 10_000, maxEntries: 50, now: clock.now });
    cache.set("a", "skills-a");

    clock.advance(9_999);
    expect(cache.get("a")).toBe("skills-a");

    clock.advance(1);
    expect(cache.get("a")).toBeUndefined();
    expect(cache.size()).toBe(0);
  });

  it("evicts expired entries on write, so the map does not grow with stale workspaces", () => {
    const clock = makeClock();
    const cache = createSkillListCache<string>({ ttlMs: 10_000, maxEntries: 50, now: clock.now });
    cache.set("old-1", "x");
    cache.set("old-2", "x");
    clock.advance(10_000);

    cache.set("fresh", "y");
    expect(cache.size()).toBe(1);
    expect(cache.get("fresh")).toBe("y");
  });

  it("caps the number of entries by dropping the oldest inserted", () => {
    const clock = makeClock();
    const cache = createSkillListCache<string>({ ttlMs: 10_000, maxEntries: 2, now: clock.now });
    cache.set("a", "1");
    cache.set("b", "2");
    cache.set("c", "3");

    expect(cache.size()).toBe(2);
    expect(cache.get("a")).toBeUndefined();
    expect(cache.get("b")).toBe("2");
    expect(cache.get("c")).toBe("3");
  });

  it("moves a re-set key to the newest position so it is not evicted first", () => {
    const clock = makeClock();
    const cache = createSkillListCache<string>({ ttlMs: 10_000, maxEntries: 2, now: clock.now });
    cache.set("a", "1");
    cache.set("b", "2");
    cache.set("a", "1-again");
    cache.set("c", "3");

    expect(cache.get("a")).toBe("1-again");
    expect(cache.get("b")).toBeUndefined();
    expect(cache.get("c")).toBe("3");
  });
});

const WorkspacePathsTestLayer = Layer.empty.pipe(
  Layer.provideMerge(WorkspacePaths.layer),
  Layer.provideMerge(NodeServices.layer),
);

describe("listWorkspaceClaudeSkills", () => {
  let root: string;
  let projectRoot: string;

  beforeEach(async () => {
    root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "claude-skills-ws-"));
    projectRoot = NodePath.join(root, "workspace");
    await NodeFSP.mkdir(NodePath.join(projectRoot, ".claude", "skills", "ship"), {
      recursive: true,
    });
    await NodeFSP.writeFile(
      NodePath.join(projectRoot, ".claude", "skills", "ship", "SKILL.md"),
      "---\ndescription: Project ship\n---\n",
    );
  });

  afterEach(async () => {
    await NodeFSP.rm(root, { recursive: true, force: true });
  });

  const run = (cwd: string) =>
    Effect.runPromise(
      Effect.gen(function* () {
        const workspacePaths = yield* WorkspacePaths.WorkspacePaths;
        return yield* listWorkspaceClaudeSkills(workspacePaths, cwd);
      }).pipe(Effect.provide(WorkspacePathsTestLayer)),
    );

  it("scans a real workspace root that WorkspacePaths validates", async () => {
    expect(await run(projectRoot)).toContainEqual({
      name: "ship",
      source: "project",
      description: "Project ship",
    });
  });

  it("returns no skills for a root that does not exist, without scanning anything", async () => {
    expect(await run(NodePath.join(root, "missing-workspace"))).toEqual([]);
  });

  it("returns no skills when the root is a file rather than a directory", async () => {
    const filePath = NodePath.join(root, "not-a-dir.txt");
    await NodeFSP.writeFile(filePath, "x");
    expect(await run(filePath)).toEqual([]);
  });
});
