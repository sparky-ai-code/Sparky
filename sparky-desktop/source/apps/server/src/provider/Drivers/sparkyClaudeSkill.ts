// @effect-diagnostics nodeBuiltinImport:off

import * as fs from "node:fs";
import * as path from "node:path";

import { HEARTBEAT_INSTRUCTIONS } from "./heartbeatInstructions.ts";

// The /Sparky skill for Claude Code. Claude Code loads it from ~/.claude/skills/Sparky and
// activates it when the user's message starts with /Sparky.
export const SPARKY_CLAUDE_SKILL = `---
name: Sparky
description: Use when the user's message starts with /Sparky. Explains how to use Sparky's thread tools to start, message, steer and read other Sparky agent threads, and how to split work across background agents.
---

# Sparky

You are running inside Sparky, a desktop app that hosts agent threads. Use the sparky tools to coordinate other agents.

## Tools
- sparky_threads_list: list threads. Use it before working with threads in another project or environment.
- sparky_thread_models: list the models and reasoning options before you choose a modelSelection.
- sparky_thread_create: start a thread. Give a title and an initialMessage, because the message is what starts the agent. Use workspaceMode "new" with baseBranch "main" for work that needs its own worktree. Omit projectId to use this thread's project.
- sparky_thread_message: send a follow-up. It goes to the recipient's hidden inbox and does not appear in its chat.
- sparky_thread_steer: queue a redirect for a thread that is running now; it reads it with sparky_inbox_check.
- sparky_inbox_check: read and clear your own hidden inbox of messages from other agents. Call it at the start of a turn and when you wait on peers.
- sparky_thread_read: read a thread's progress and messages. Do not poll it in a loop.
- sparky_project_branches: list branches and worktrees before you use workspaceMode "existing".

${HEARTBEAT_INSTRUCTIONS}
## Working with background agents
- For feature work, split the job into independent parts. Start several threads in parallel, one per part, each in its own worktree.
- Give every agent a complete brief: the goal, the files to start from, the rules, and what to reply with.
- Models: use claude-haiku-5-5 for implementation, claude-opus-5-5 for design and review, and the reasoning level the user asked for.
- Tell each agent how to report back (a message to your thread id), and which commit trailer to use.
- Do not message your own thread. Plan-mode threads cannot create or message threads.
- Report to the user with a short summary. Keep agent-to-agent messages out of the user's chat.
`;

// The same guidance for the built-in Sparky agent. It goes into the system prompt without the
// Claude Code frontmatter, so the built-in harness follows the same delegation rules.
const FRONTMATTER = /^---[\s\S]*?---\n/;
export const SPARKY_AGENT_GUIDE =
  '<built_in_skill name="sparky">\n' + SPARKY_CLAUDE_SKILL.replace(FRONTMATTER, "") + "</built_in_skill>";

// Writes the skill to <homeDir>/.claude/skills/Sparky/SKILL.md. Returns false if it could not be written.
// Rewrites the file when its content differs, so an updated app always ships the current skill.
export function installSparkyClaudeSkill(homeDir: string): boolean {
  try {
    const dir = path.join(homeDir, ".claude", "skills", "Sparky");
    const file = path.join(dir, "SKILL.md");
    if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === SPARKY_CLAUDE_SKILL) return true;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, SPARKY_CLAUDE_SKILL, "utf8");
    return true;
  } catch {
    return false;
  }
}
