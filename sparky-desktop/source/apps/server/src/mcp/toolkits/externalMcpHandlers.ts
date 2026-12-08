import * as Crypto from "effect/Crypto";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";

import * as ServerSettings from "../../serverSettings.ts";
import type { McpServerConfig } from "@sparky/contracts";
import { callExternalMcpTool, listExternalMcpTools } from "../ExternalMcp.ts";
import { ExternalMcpToolkit } from "./externalMcpTools.ts";

const MAX_STDIO_ARGS = 64;

class ExternalMcpCallError extends Data.TaggedError("ExternalMcpCallError")<{
  readonly message: string;
}> {}

const toCallError = (error: unknown) =>
  new ExternalMcpCallError({ message: error instanceof Error ? error.message : String(error) });

function buildServerConfig(
  id: string,
  input: {
    readonly name: string;
    readonly url?: string | undefined;
    readonly authorizationToken?: string | undefined;
    readonly command?: string | undefined;
    readonly args?: ReadonlyArray<string> | undefined;
  },
): { readonly server: McpServerConfig } | { readonly error: string } {
  const name = input.name.trim();
  if (!name) return { error: "Enter a name for the MCP server." };
  const command = input.command?.trim() ?? "";

  if (command) {
    if (input.url?.trim())
      return { error: "Use either a URL or a command for an MCP server, not both." };
    if (/[\r\n\0]/u.test(command))
      return { error: "The MCP server command contains invalid characters." };
    const args = input.args ?? [];
    if (args.length > MAX_STDIO_ARGS) return { error: `Use at most ${MAX_STDIO_ARGS} arguments.` };
    return {
      server: {
        id,
        name,
        transport: "stdio",
        url: "",
        command,
        args: [...args],
        authorizationToken: "",
        authorizationTokenRedacted: false,
        // Saved disabled: starting a local process needs the user's approval in Settings.
        enabled: false,
      },
    };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(input.url ?? "");
  } catch {
    return {
      error:
        "Enter a valid HTTP or HTTPS MCP server URL, or a command to start a local MCP server.",
    };
  }
  if (
    !["http:", "https:"].includes(parsedUrl.protocol) ||
    parsedUrl.username ||
    parsedUrl.password
  ) {
    return { error: "MCP server URLs must use HTTP or HTTPS and cannot embed credentials." };
  }
  return {
    server: {
      id,
      name,
      transport: "http",
      url: parsedUrl.toString(),
      command: "",
      args: [],
      authorizationToken: input.authorizationToken ?? "",
      authorizationTokenRedacted: false,
      enabled: true,
    },
  };
}

/**
 * Settings and the random source are captured once when the toolkit layer is built, so
 * handler effects have no requirements. Settings read failures are infrastructure defects.
 */
export const ExternalMcpToolkitHandlersLive = ExternalMcpToolkit.toLayer(
  Effect.gen(function* () {
    const settings = yield* ServerSettings.ServerSettingsService;
    const crypto = yield* Crypto.Crypto;

    return {
      sparky_mcp_setup_server: (input) =>
        Effect.gen(function* () {
          const built = buildServerConfig(yield* crypto.randomUUIDv4, input);
          if ("error" in built) return { error: built.error };
          const { server } = built;
          const nameTaken = (servers: ReadonlyArray<McpServerConfig>) =>
            servers.some((candidate) => candidate.name.toLowerCase() === server.name.toLowerCase());

          if (server.transport === "stdio") {
            // Nothing is launched by this call. The user reviews the command in Settings and
            // enables it there, which is the approval step.
            const current = yield* settings.getSettings;
            if (nameTaken(current.mcpServers)) {
              return { error: `An MCP server named '${server.name}' is already configured.` };
            }
            yield* settings.updateSettings({ mcpServers: [...current.mcpServers, server] });
            return {
              configured: true,
              serverName: server.name,
              transport: "stdio",
              enabled: false,
              needsUserApproval: true,
              message:
                "The server is saved but not started. Ask the user to review the command and turn the server on in Settings > MCP; its tools become available then, without a restart.",
            };
          }

          // Remote servers are checked before saving, so a server that cannot answer is never stored.
          const tools = yield* Effect.tryPromise({
            try: () => listExternalMcpTools(server),
            catch: () => new ExternalMcpCallError({ message: "MCP connection failed." }),
          }).pipe(Effect.catch((error) => Effect.succeed({ error: error.message })));
          if (!Array.isArray(tools)) return tools;
          // Re-read settings after the network call so a concurrent add or remove is not lost.
          const latest = yield* settings.getSettings;
          if (nameTaken(latest.mcpServers)) {
            return { error: `An MCP server named '${server.name}' is already configured.` };
          }
          yield* settings.updateSettings({ mcpServers: [...latest.mcpServers, server] });
          return {
            configured: true,
            serverName: server.name,
            transport: "http",
            toolCount: tools.length,
            tools: tools.map((tool) =>
              typeof tool === "object" && tool !== null && "name" in tool
                ? String(tool.name)
                : "(unnamed tool)",
            ),
          };
        }).pipe(Effect.orDie),
      sparky_mcp_remove_server: (input) =>
        Effect.gen(function* () {
          const current = yield* settings.getSettings;
          const name = input.name.trim().toLowerCase();
          const remaining = current.mcpServers.filter(
            (server) => server.name.toLowerCase() !== name,
          );
          if (remaining.length === current.mcpServers.length) {
            return { error: `No MCP server named '${input.name}' is configured.` };
          }
          yield* settings.updateSettings({ mcpServers: remaining });
          return { removed: true, serverName: input.name.trim() };
        }).pipe(Effect.orDie),
      sparky_mcp_list_tools: (input) =>
        Effect.gen(function* () {
          const configured = (yield* settings.getSettings).mcpServers.filter(
            (server) => server.enabled,
          );
          const selected = input.serverName
            ? configured.filter((server) => server.name === input.serverName)
            : configured;
          return yield* Effect.forEach(
            selected,
            (server) =>
              Effect.tryPromise({
                try: () => listExternalMcpTools(server),
                catch: toCallError,
              }).pipe(
                Effect.map((tools) => ({ serverName: server.name, tools })),
                Effect.catch((error) =>
                  Effect.succeed({ serverName: server.name, error: error.message }),
                ),
              ),
            { concurrency: 4 },
          );
        }).pipe(Effect.orDie),
      sparky_mcp_call_tool: (input) =>
        Effect.gen(function* () {
          const server = (yield* settings.getSettings).mcpServers.find(
            (candidate) => candidate.enabled && candidate.name === input.serverName,
          );
          if (!server)
            return { error: `MCP server '${input.serverName}' is not configured or enabled.` };
          return yield* Effect.tryPromise({
            try: () => callExternalMcpTool(server, input.toolName, input.arguments),
            catch: toCallError,
          }).pipe(Effect.catch((error) => Effect.succeed({ error: error.message })));
        }).pipe(Effect.orDie),
    };
  }),
);
