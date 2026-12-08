// @effect-diagnostics nodeBuiltinImport:off

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { installSparkyClaudeSkill, SPARKY_CLAUDE_SKILL } from "./sparkyClaudeSkill.ts";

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
