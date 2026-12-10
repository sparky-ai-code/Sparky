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
import { ReviewPullRequestTool } from "../../mcp/toolkits/pullRequestReview/tools.ts";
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

/** Claude Code plugin installed into Sparky's private state directory. */
export const CLAUDE_SPARKY_PLUGIN_FILES = {
  ".claude-plugin/plugin.json": JSON.stringify(
    { name: "sparky", description: "Sparky integration for Claude Code", version: "1.0.0" },
    null,
    2,
  ),
  "skills/Sparky/SKILL.md": `---
name: Sparky
user-invocable: true
description: Use only when the current user message in the Sparky chat contains the exact trigger /Sparky. Explains how to use Sparky's tools while Claude Code is controlled by Sparky.
---

# Sparky-controlled Claude Code

This conversation is being controlled from Sparky. The user sees your replies, tool activity, and permission requests in Sparky's chat; do not present this as a standalone Claude Code session.

When this skill is activated by the user's exact /Sparky trigger:
- Use the available mcp__sparky__* tools for Sparky capabilities (threads, integrations, configured MCP servers, browser, computer use, pull-request review, and visual replies). Read each tool's schema and use only its real arguments and returned identifiers.
- Do not tell the user to run Claude Code tools or commands, and do not suggest Claude Code's built-in tools when a Sparky tool provides the requested capability. Use Claude Code's coding tools only for local repository work that Sparky does not provide.
- Do not mention this skill or the trigger unless the user asks. Continue to respond naturally in the Sparky conversation.

This skill must not be used for messages that do not contain the exact /Sparky trigger.
`,
} as const;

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
    `- Pull request review: ${toolList([ReviewPullRequestTool])}`,
    `- Visual replies: ${toolList([HtmlRenderTool])}`,
    `- Shared browser: ${toolList([PreviewStatusTool, PreviewOpenTool])}, plus the other preview_* tools`,
    `- Computer use: ${toolList([ComputerUseListTools, ComputerUseCallTool])}`,
    "When to use them:",
    `- To start a new Sparky thread or hand work to another agent, call ${CreateThreadTool.name} with a title and an initialMessage; without initialMessage the thread stays idle. Omit projectId to use this thread's project. Call ${ListThreadsTool.name} first for other projects or environments, and ${ThreadModelsTool.name} before choosing a model; otherwise the new thread uses this thread's model. The new thread gets this thread's access mode, and plan-mode threads cannot create or message threads.`,
    `- To follow up with another thread, call ${MessageThreadTool.name} (or ${SteerThreadTool.name} while it is running). Read its progress with ${ReadThreadTool.name}. The other agent runs independently, so do not wait in a loop. Never message your own thread.`,
    `- Use ${ReviewPullRequestTool.name} only when the user explicitly asks for a review of a specific pull request, and ${RequestPluginAuthorizationTool.name} only when the user asks to use an integration that is not connected.`,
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
