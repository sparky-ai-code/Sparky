// @effect-diagnostics nodeBuiltinImport:off

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { HEARTBEAT_INSTRUCTIONS } from "./heartbeatInstructions.ts";
import { installOpenCodeSkill } from "./OpenCodeDriver.ts";
import { installSparkyClaudeSkill, SPARKY_AGENT_GUIDE, SPARKY_CLAUDE_SKILL } from "./sparkyClaudeSkill.ts";

const skillFile = (home: string) => path.join(home, ".claude", "skills", "Sparky", "SKILL.md");

describe("installSparkyClaudeSkill", () => {
  it("writes the skill into ~/.claude/skills/Sparky on a fresh machine", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "sparky-skill-"));
    expect(installSparkyClaudeSkill(home)).toBe(true);
    expect(fs.readFileSync(skillFile(home), "utf8")).toBe(SPARKY_CLAUDE_SKILL);
  });

  it("is idempotent when the skill is already current", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "sparky-skill-"));
    installSparkyClaudeSkill(home);
    expect(installSparkyClaudeSkill(home)).toBe(true);
    expect(fs.readFileSync(skillFile(home), "utf8")).toBe(SPARKY_CLAUDE_SKILL);
  });

  it("replaces an outdated copy", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "sparky-skill-"));
    fs.mkdirSync(path.dirname(skillFile(home)), { recursive: true });
    fs.writeFileSync(skillFile(home), "old content");
    expect(installSparkyClaudeSkill(home)).toBe(true);
    expect(fs.readFileSync(skillFile(home), "utf8")).toBe(SPARKY_CLAUDE_SKILL);
  });

  it("names the skill Sparky and activates on /Sparky", () => {
    expect(SPARKY_CLAUDE_SKILL).toMatch(/^---\nname: Sparky\n/);
    expect(SPARKY_CLAUDE_SKILL).toContain("starts with /Sparky");
  });

  it("returns false when the skill cannot be written", () => {
    const blocker = fs.mkdtempSync(path.join(os.tmpdir(), "sparky-skill-"));
    const notADir = path.join(blocker, "file");
    fs.writeFileSync(notADir, "x");
    expect(installSparkyClaudeSkill(notADir)).toBe(false);
  });
});

// The heartbeat section must be identical in all three places: the built-in system prompt,
// the Claude Code skill, and the OpenCode skill. Each check requires the exact shared text,
// so any edited copy fails here.
describe("heartbeat instructions", () => {
  it("are present verbatim in the built-in Sparky system prompt", () => {
    expect(SPARKY_AGENT_GUIDE).toContain(HEARTBEAT_INSTRUCTIONS);
  });

  it("are present verbatim in the Claude Code Sparky skill", () => {
    expect(SPARKY_CLAUDE_SKILL).toContain(HEARTBEAT_INSTRUCTIONS);
  });

  it("are present verbatim in the OpenCode Sparky skill", () => {
    const configRoot = fs.mkdtempSync(path.join(os.tmpdir(), "sparky-opencode-skill-"));
    expect(installOpenCodeSkill(configRoot, "0.0.0-test")).toBe(true);
    const written = fs.readFileSync(path.join(configRoot, "skills", "Sparky", "SKILL.md"), "utf8");
    expect(written).toContain(HEARTBEAT_INSTRUCTIONS);
  });

  it("name the three heartbeat tools", () => {
    expect(HEARTBEAT_INSTRUCTIONS).toContain("heartbeat_set");
    expect(HEARTBEAT_INSTRUCTIONS).toContain("heartbeat_clear");
    expect(HEARTBEAT_INSTRUCTIONS).toContain("heartbeat_list");
  });

  // These argument names must match the heartbeat_set schema on the server (PR #231).
  it("use the server argument names", () => {
    expect(HEARTBEAT_INSTRUCTIONS).toContain("{ delaySeconds, prompt, recurring }");
    expect(HEARTBEAT_INSTRUCTIONS).not.toContain("intervalSeconds");
  });
});
