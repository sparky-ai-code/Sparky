import * as Crypto from "effect/Crypto";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";

import * as ServerSettings from "../../serverSettings.ts";
import type { McpServerConfig } from "@sparky/contracts";
import { callExternalMcpTool, listExternalMcpTools } from "../ExternalMcp.ts";
import { ExternalMcpToolkit } from "./externalMcpTools.ts";

class ExternalMcpCallError extends Data.TaggedError("ExternalMcpCallError")<{
  readonly message: string;
}> {}

const fixedCallError = (message: string) => () => new ExternalMcpCallError({ message });

const causeCallError = (cause: unknown) =>
  new ExternalMcpCallError({ message: cause instanceof Error ? cause.message : String(cause) });

/**
 * Handlers capture their services once when the toolkit layer is built, so the
 * handler effects have no requirements. Settings and crypto failures are
 * infrastructure defects here, not tool-level failures.
 */
export const ExternalMcpToolkitHandlersLive = ExternalMcpToolkit.toLayer(
  Effect.gen(function* () {
    const settings = yield* ServerSettings.ServerSettingsService;
    const crypto = yield* Crypto.Crypto;

    return {
      sparky_mcp_setup_server: (input) =>
        Effect.gen(function* () {
          const current = yield* settings.getSettings;
          const name = input.name.trim();
          if (!name) return { error: "Enter a name for the MCP server." };
          let parsedUrl: URL;
          try {
            parsedUrl = new URL(input.url);
          } catch {
            return { error: "Enter a valid HTTP or HTTPS MCP server URL." };
          }
          if (
            !["http:", "https:"].includes(parsedUrl.protocol) ||
            parsedUrl.username ||
            parsedUrl.password
          ) {
            return {
              error: "MCP server URLs must use HTTP or HTTPS and cannot embed credentials.",
            };
          }
          if (
            current.mcpServers.some((server) => server.name.toLowerCase() === name.toLowerCase())
          ) {
            return { error: `An MCP server named '${name}' is already configured.` };
          }
          const id = yield* crypto.randomUUIDv4;
          const server: McpServerConfig = {
            id,
            name,
            url: parsedUrl.toString(),
            authorizationToken: input.authorizationToken ?? "",
            authorizationTokenRedacted: false,
            enabled: true,
          };
          const tools = yield* Effect.tryPromise({
            try: () => listExternalMcpTools(server),
            catch: fixedCallError("MCP connection failed."),
          }).pipe(Effect.catch((error) => Effect.succeed({ error: error.message })));
          if (!Array.isArray(tools)) return tools;
          yield* settings.updateSettings({ mcpServers: [...current.mcpServers, server] });
          return {
            configured: true,
            serverName: name,
            toolCount: tools.length,
            tools: tools.map((tool) =>
              typeof tool === "object" && tool !== null && "name" in tool
                ? String(tool.name)
                : "(unnamed tool)",
            ),
          };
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
                catch: causeCallError,
              }).pipe(
                Effect.map((tools) => ({ serverName: server.name, tools })),
                Effect.catch((error) =>
                  Effect.succeed({
                    serverName: server.name,
                    error: error.message,
                  }),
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
            catch: causeCallError,
          }).pipe(Effect.catch((error) => Effect.succeed({ error: error.message })));
        }).pipe(Effect.orDie),
    };
  }),
);
