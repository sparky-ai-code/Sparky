// @effect-diagnostics nodeBuiltinImport:off - Sparky skill install and Commander memory files are Node filesystem boundaries.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import * as Context from "effect/Context";
import * as Option from "effect/Option";
import { Tool } from "effect/unstable/ai";

import { ExternalMcpToolkit } from "../../mcp/toolkits/externalMcpTools.ts";
import { HtmlRenderTool } from "../../mcp/toolkits/htmlRender.ts";
import { ComputerUseCallTool, ComputerUseListTools } from "../../mcp/toolkits/computerUseTools.ts";
import {
  PluginCallTool,
  RequestPluginAuthorizationTool,
} from "../../mcp/toolkits/plugins/tools.ts";
import { PreviewOpenTool, PreviewStatusTool } from "../../mcp/toolkits/preview/tools.ts";
import {
  CreateThreadTool,
  ListThreadsTool,
  MessageThreadTool,
  ReadThreadTool,
  SteerThreadTool,
  ThreadModelsTool,
  ThreadTools,
} from "../../mcp/toolkits/threads/tools.ts";

/**
 * Name of Sparky's own MCP server in Claude Code's `--mcp-config`. Claude Code
 * exposes each of its tools as `mcp__<server>__<tool>`.
 */
export const CLAUDE_SPARKY_MCP_SERVER_NAME = "sparky";
const SPARKY_TOOL_PREFIX = `mcp__${CLAUDE_SPARKY_MCP_SERVER_NAME}__`;
const APPEND_SYSTEM_PROMPT_FLAG = "--append-system-prompt";

/** Path of the skill inside the Claude Code plugin Sparky installs. */
export const CLAUDE_SPARKY_SKILL_PATH = "skills/Sparky/SKILL.md";

/**
 * Source of the Sparky skill. `{{SKILL_VERSION}}` and `{{COMMANDER_MEMORY_RULE}}`
 * are filled in when the skill is installed for a given userdata folder.
 */
const SPARKY_SKILL_SOURCE = `---
name: Sparky
user-invocable: true
version: {{SKILL_VERSION}}
description: Use only when the current user message in the Sparky chat contains the exact trigger /Sparky. Explains how to use Sparky's tools while Claude Code is controlled by Sparky.
---

# Sparky-controlled Claude Code

This conversation is being controlled from Sparky. The user sees your replies, tool activity, and permission requests in Sparky's chat; do not present this as a standalone Claude Code session.

When this skill is activated by the user's exact /Sparky trigger:
- Use the available mcp__sparky__* tools for Sparky capabilities (threads, integrations, configured MCP servers, browser, computer use, pull-request review, and visual replies). Read each tool's schema and use only its real arguments and returned identifiers.
- Do not tell the user to run Claude Code tools or commands, and do not suggest Claude Code's built-in tools when a Sparky tool provides the requested capability. Use Claude Code's coding tools only for local repository work that Sparky does not provide.
- Do not mention this skill or the trigger unless the user asks. Continue to respond naturally in the Sparky conversation.

This skill must not be used for messages that do not contain the exact /Sparky trigger.

## Commander memory location

{{COMMANDER_MEMORY_RULE}}

## Skill updates

Sparky generates this file and rewrites it whenever its version changes; the \`version\` line identifies the copy. Do not edit the installed copy, because Sparky overwrites it on the next start.
`;

/**
 * Version of the skill: a hash of its source. Any change to the skill text
 * changes this value, which is what the installed copy is checked against.
 */
export const CLAUDE_SPARKY_SKILL_VERSION = createHash("sha256")
  .update(SPARKY_SKILL_SOURCE)
  .digest("hex")
  .slice(0, 16);

/**
 * Rule that tells Claude where the Commander memory file is for this user.
 * The userdata folder is resolved on the user's machine at install time and
 * written in as an exact path. Without it, Claude is told to search rather
 * than guess.
 */
export function claudeSparkyCommanderMemoryRule(userDataDir: string | undefined): string {
  const dir = userDataDir?.trim();
  if (!dir) {
    return "The Sparky userdata folder could not be resolved when this skill was installed, so no path is written here. Do not guess a path. Search for Sparky-Commander.md under the Sparky userdata folder, and use the match inside the commanders folder that belongs to the Commander thread.";
  }
  const commandersDir = join(dir, "commanders");
  const memoryPath = join(commandersDir, "<commander-thread-id>", "Sparky-Commander.md");
  return [
    `The Commander memory file for this user is ${memoryPath}.`,
    "Here <commander-thread-id> is the id of the Commander thread that owns the memory. Read that file when you need the Commander memory.",
    `If you do not know the thread id, or the file is missing, search for Sparky-Commander.md under ${commandersDir}. Do not guess other paths.`,
  ].join(" ");
}

/** The skill markdown for one userdata folder. */
export function renderClaudeSparkySkill(options: { readonly userDataDir: string | undefined }): string {
  return SPARKY_SKILL_SOURCE.replace("{{SKILL_VERSION}}", () => CLAUDE_SPARKY_SKILL_VERSION).replace(
    "{{COMMANDER_MEMORY_RULE}}",
    () => claudeSparkyCommanderMemoryRule(options.userDataDir),
  );
}

/**
 * Claude Code plugin Sparky installs into its private state directory, with
 * the skill resolved for `userDataDir`.
 */
export function buildClaudeSparkyPluginFiles(options: {
  readonly userDataDir: string | undefined;
}): Readonly<Record<string, string>> {
  return {
    ".claude-plugin/plugin.json": JSON.stringify(
      { name: "sparky", description: "Sparky integration for Claude Code", version: "1.0.0" },
      null,
      2,
    ),
    [CLAUDE_SPARKY_SKILL_PATH]: renderClaudeSparkySkill(options),
  };
}

/** Plugin files with no userdata folder resolved (no Commander path written). */
export const CLAUDE_SPARKY_PLUGIN_FILES = buildClaudeSparkyPluginFiles({ userDataDir: undefined });

const COMMANDER_MEMORY_FILE = "Sparky-Commander.md";
const COMMANDER_THREAD_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/u;
const COMMANDER_INDEX_FILE_NAME = "index.json";

/**
 * Creates or updates the Commander memory file at the path the skill names:
 * `<userDataDir>/commanders/<commanderThreadId>/Sparky-Commander.md`. With no
 * `content`, an existing file is kept and a missing one is created with an
 * empty heading. Returns the file path.
 */
export async function writeSparkyCommanderMemory(options: {
  readonly userDataDir: string;
  readonly commanderThreadId: string;
  readonly content?: string | undefined;
}): Promise<string> {
  if (!COMMANDER_THREAD_ID_PATTERN.test(options.commanderThreadId)) {
    throw new Error(`Invalid Commander thread id: ${options.commanderThreadId}`);
  }
  const dir = join(options.userDataDir, "commanders", options.commanderThreadId);
  const file = join(dir, COMMANDER_MEMORY_FILE);
  await mkdir(dir, { recursive: true });
  if (options.content !== undefined) {
    await writeFile(file, options.content, "utf8");
  } else if ((await readFile(file, "utf8").catch(() => undefined)) === undefined) {
    await writeFile(file, "# Sparky Commander memory\n", "utf8");
  }
  return file;
}

/**
 * Thread ids of every Commander in the commander store index at
 * `<userDataDir>/commanders/index.json` (keys of its `commanders` map). A
 * missing or unreadable index yields no ids.
 */
export async function readCommanderThreadIds(userDataDir: string): Promise<ReadonlyArray<string>> {
  const text = await readFile(join(userDataDir, "commanders", COMMANDER_INDEX_FILE_NAME), "utf8").catch(
    () => undefined,
  );
  if (text === undefined) return [];
  try {
    const parsed = JSON.parse(text) as { readonly commanders?: unknown };
    if (typeof parsed.commanders !== "object" || parsed.commanders === null) return [];
    return Object.keys(parsed.commanders).filter((id) => COMMANDER_THREAD_ID_PATTERN.test(id));
  } catch {
    return [];
  }
}

/**
 * Creates Sparky-Commander.md for every Commander in the index. A Commander
 * whose file cannot be written is skipped so the others still get theirs.
 * Existing memory files are kept.
 */
export async function syncSparkyCommanderMemory(userDataDir: string): Promise<void> {
  for (const commanderThreadId of await readCommanderThreadIds(userDataDir)) {
    try {
      await writeSparkyCommanderMemory({ userDataDir, commanderThreadId });
    } catch {
      // Isolated per Commander: one failing file must not block the rest.
    }
  }
}

/** Provider-only marker kept out of Sparky's persisted/displayed chat message. */
export function claudeProviderMessageText(text: string): string {
  return `${text}\n\n<!-- /Sparky -->`;
}

/** The slice of Sparky's per-thread MCP credential that Claude Code needs. */
export interface ClaudeSparkyMcpSession {
  readonly endpoint: string;
  readonly authorizationHeader: string;
}

/** Name Claude Code gives a Sparky MCP tool. */
export const claudeSparkyToolName = (tool: { readonly name: string }): string =>
  `${SPARKY_TOOL_PREFIX}${tool.name}`;

/**
 * The Sparky tool name behind a Claude Code tool name, or undefined when the
 * tool does not come from Sparky's MCP server. The timeline knows Sparky's
 * tools by their plain names, the same as for other providers.
 */
export function sparkyToolNameOf(claudeToolName: string): string | undefined {
  return claudeToolName.startsWith(SPARKY_TOOL_PREFIX) &&
    claudeToolName.length > SPARKY_TOOL_PREFIX.length
    ? claudeToolName.slice(SPARKY_TOOL_PREFIX.length)
    : undefined;
}

/**
 * `--mcp-config` value for Sparky's MCP server: Streamable HTTP on loopback,
 * authorized with the thread's provider-scoped bearer credential.
 */
export function claudeSparkyMcpConfig(session: ClaudeSparkyMcpSession): string {
  return JSON.stringify({
    mcpServers: {
      [CLAUDE_SPARKY_MCP_SERVER_NAME]: {
        type: "http",
        url: session.endpoint,
        headers: { Authorization: session.authorizationHeader },
      },
    },
  });
}

const toolTitle = (tool: Tool.Any): string =>
  Option.getOrElse(Context.getOption(tool.annotations, Tool.Title), () => tool.name);

const toolList = (tools: ReadonlyArray<Tool.Any>): string =>
  tools.map((tool) => `${claudeSparkyToolName(tool)} (${toolTitle(tool)})`).join(", ");

/**
 * Short instruction block appended to Claude Code's system prompt. Tool names
 * come from the same definitions the MCP server registers, so a rename cannot
 * leave this text stale. Without a Sparky MCP session it only says where
 * Claude is running.
 */
export function buildClaudeSparkyInstructions(options: { readonly mcp: boolean }): string {
  const intro =
    "You are running inside Sparky, a desktop app that hosts Claude Code threads. " +
    "The user talks to you in a Sparky thread, and your replies, tool calls and permission requests appear there.";
  if (!options.mcp) return intro;
  return [
    intro,
    `Sparky provides tools through the MCP server "${CLAUDE_SPARKY_MCP_SERVER_NAME}". ` +
      `Each tool is named ${SPARKY_TOOL_PREFIX}<tool>. If one is not in your tool list it may be deferred: look it up by its exact name before saying it does not exist. ` +
      "Call every tool with the arguments in its input schema. Do not guess argument names, and use ids that Sparky tools returned, never invented ones.",
    "Tools:",
    `- Threads: ${toolList(ThreadTools)}`,
    `- Integrations: ${toolList([RequestPluginAuthorizationTool, PluginCallTool])}`,
    `- MCP servers configured in Sparky settings: ${toolList(Object.values(ExternalMcpToolkit.tools))}`,
    `- Visual replies: ${toolList([HtmlRenderTool])}`,
    `- Shared browser: ${toolList([PreviewStatusTool, PreviewOpenTool])}, plus the other preview_* tools`,
    `- Computer use: ${toolList([ComputerUseListTools, ComputerUseCallTool])}`,
    "When to use them:",
    `- To start a new Sparky thread or hand work to another agent, call ${CreateThreadTool.name} with a title and an initialMessage; without initialMessage the thread stays idle. Omit projectId to use this thread's project. Call ${ListThreadsTool.name} first for other projects or environments, and ${ThreadModelsTool.name} before choosing a model; otherwise the new thread uses this thread's model. The new thread gets this thread's access mode, and plan-mode threads cannot create or message threads.`,
    `- To follow up with another thread, call ${MessageThreadTool.name} (or ${SteerThreadTool.name} while it is running). Read its progress with ${ReadThreadTool.name}. The other agent runs independently, so do not wait in a loop. Never message your own thread.`,
    `- Use ${RequestPluginAuthorizationTool.name} only when the user asks to use an integration that is not connected.`,
    "- Use the shared browser only for explicit browser requests or UI checks; use your normal web tools for research.",
  ].join("\n");
}

/**
 * Splits `--append-system-prompt` out of the user's configured launch
 * arguments. Claude Code takes a single value for the flag, so Sparky merges
 * the user's text with its own instead of overriding it.
 */
export function splitClaudeAppendSystemPrompt(launchArgs: ReadonlyArray<string>): {
  readonly args: ReadonlyArray<string>;
  readonly prompt: string | undefined;
} {
  const args: string[] = [];
  const prompts: string[] = [];
  for (let index = 0; index < launchArgs.length; index += 1) {
    const arg = launchArgs[index]!;
    if (arg === APPEND_SYSTEM_PROMPT_FLAG) {
      const value = launchArgs[index + 1];
      if (value === undefined) {
        args.push(arg);
        continue;
      }
      prompts.push(value);
      index += 1;
    } else if (arg.startsWith(`${APPEND_SYSTEM_PROMPT_FLAG}=`)) {
      prompts.push(arg.slice(APPEND_SYSTEM_PROMPT_FLAG.length + 1));
    } else {
      args.push(arg);
    }
  }
  const prompt = prompts
    .map((value) => value.trim())
    .filter(Boolean)
    .join("\n\n");
  return { args, prompt: prompt || undefined };
}

/**
 * Launch arguments Sparky adds to a Claude Code process: its MCP server (when
 * the thread has a credential) and the instruction block. The MCP config is
 * added next to, not instead of, the user's own MCP servers: project threads
 * never set `--strict-mcp-config`, and this keeps it that way.
 */
export function claudeSparkyArgs(options: {
  readonly mcp: ClaudeSparkyMcpSession | undefined;
  readonly pluginDir?: string | undefined;
  readonly userPrompt?: string | undefined;
}): ReadonlyArray<string> {
  const instructions = buildClaudeSparkyInstructions({ mcp: options.mcp !== undefined });
  return [
    ...(options.pluginDir ? ["--plugin-dir", options.pluginDir] : []),
    ...(options.mcp ? ["--mcp-config", claudeSparkyMcpConfig(options.mcp)] : []),
    APPEND_SYSTEM_PROMPT_FLAG,
    options.userPrompt ? `${options.userPrompt}\n\n${instructions}` : instructions,
  ];
}
