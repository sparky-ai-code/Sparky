import { ServerSettingsError } from "@sparky/contracts";
import * as Schema from "effect/Schema";
import { Tool, Toolkit } from "effect/unstable/ai";

import * as ServerSettings from "../../serverSettings.ts";

// Handlers read and update the saved MCP server list, so the settings service and its error are part of the tool contract.
const dependencies = [ServerSettings.ServerSettingsService];

export const McpListTools = Tool.make("sparky_mcp_list_tools", {
  description:
    "List the tools exposed by MCP servers configured in Sparky settings. Call this before using a configured external MCP server.",
  parameters: Schema.Struct({ serverName: Schema.optional(Schema.String) }),
  success: Schema.Unknown,
  failure: ServerSettingsError,
  dependencies,
})
  .annotate(Tool.Title, "List configured MCP tools")
  .annotate(Tool.OpenWorld, true)
  .annotate(Tool.Destructive, false);

export const McpSetupServer = Tool.make("sparky_mcp_setup_server", {
  description:
    'Add an MCP server to Sparky settings, live: validate it, connect, discover its tools, and save it. Two kinds: a streamable HTTP server (pass `url`, optionally `authorizationToken`), or a local stdio server started as a process (pass `command` and `args`, for example command `npx` with args ["-y", "@modelcontextprotocol/server-filesystem", "C:/path"]). A streamable HTTP server is checked, then saved enabled, and its tools can be used right away with sparky_mcp_list_tools and sparky_mcp_call_tool. A stdio server is saved disabled and not started: the user must review the command and turn it on in Settings > MCP first, which starts it live without a restart. Only do this when the user asks to add the server. Bearer tokens are stored as secrets and must never be repeated in the response.',
  parameters: Schema.Struct({
    name: Schema.String,
    url: Schema.optional(Schema.String),
    authorizationToken: Schema.optional(Schema.String),
    command: Schema.optional(Schema.String),
    args: Schema.optional(Schema.Array(Schema.String)),
  }),
  success: Schema.Unknown,
  failure: ServerSettingsError,
  dependencies,
})
  .annotate(Tool.Title, "Set up MCP server")
  .annotate(Tool.OpenWorld, true)
  .annotate(Tool.Destructive, true);

export const McpRemoveServer = Tool.make("sparky_mcp_remove_server", {
  description:
    "Remove an MCP server that was added to Sparky settings. Only do this when the user asks to remove it.",
  parameters: Schema.Struct({ name: Schema.String }),
  success: Schema.Unknown,
  failure: Schema.Never,
})
  .annotate(Tool.Title, "Remove MCP server")
  .annotate(Tool.OpenWorld, false)
  .annotate(Tool.Destructive, true);

export const McpCallTool = Tool.make("sparky_mcp_call_tool", {
  description:
    "Call a tool on an MCP server configured in Sparky settings. Use sparky_mcp_list_tools first to get the exact server and tool names.",
  parameters: Schema.Struct({
    serverName: Schema.String,
    toolName: Schema.String,
    arguments: Schema.Record(Schema.String, Schema.Unknown),
  }),
  success: Schema.Unknown,
  failure: ServerSettingsError,
  dependencies,
})
  .annotate(Tool.Title, "Call configured MCP tool")
  .annotate(Tool.OpenWorld, true)
  .annotate(Tool.Destructive, true);

export const ExternalMcpToolkit = Toolkit.make(
  McpSetupServer,
  McpRemoveServer,
  McpListTools,
  McpCallTool,
);
