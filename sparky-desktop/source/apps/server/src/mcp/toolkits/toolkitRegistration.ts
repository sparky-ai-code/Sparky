import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { McpSchema, McpServer, Tool } from "effect/unstable/ai";
import * as SqlClient from "effect/unstable/sql/SqlClient";

import * as McpInvocationContext from "../McpInvocationContext.ts";

export type ToolkitInvocation = McpInvocationContext.McpInvocationScope;
export type ToolkitEffect = Effect.Effect<unknown, Error, SqlClient.SqlClient>;

export const failureMessage = (cause: Cause.Cause<unknown>): string => {
  const error = Cause.squash(cause);
  return error instanceof Error ? error.message : String(error);
};

export const toolResponse = (result: unknown, isError: boolean): McpSchema.CallToolResult =>
  new McpSchema.CallToolResult({
    isError,
    structuredContent: isError ? { error: String(result) } : { result },
    content: [{ type: "text", text: isError ? String(result) : JSON.stringify(result) }],
  });

/**
 * Registers one Sparky-owned MCP tool. The handler runs with the caller's
 * invocation scope and the SQL client, and every failure becomes an MCP error
 * result instead of a protocol error.
 */
export const registerToolkitTool = (
  tool: Tool.Any,
  invoke: (payload: unknown, scope: ToolkitInvocation) => ToolkitEffect,
) =>
  Effect.gen(function* () {
    const server = yield* McpServer.McpServer;
    const sql = yield* SqlClient.SqlClient;
    return yield* server.addTool({
      tool: new McpSchema.Tool({
        name: tool.name,
        description: Tool.getDescription(tool),
        inputSchema: Tool.getJsonSchema(tool),
        annotations: {
          ...Context.getOption(tool.annotations, Tool.Title).pipe(
            Option.map((title) => ({ title })),
            Option.getOrUndefined,
          ),
          readOnlyHint: Context.get(tool.annotations, Tool.Readonly),
          destructiveHint: Context.get(tool.annotations, Tool.Destructive),
          idempotentHint: Context.get(tool.annotations, Tool.Idempotent),
          openWorldHint: Context.get(tool.annotations, Tool.OpenWorld),
        },
      }),
      annotations: tool.annotations,
      handle: (payload) =>
        Effect.withFiber((fiber) => {
          const scope = Context.getUnsafe(
            fiber.context,
            McpInvocationContext.McpInvocationContext,
          );
          return invoke(payload, scope).pipe(
            Effect.provideService(SqlClient.SqlClient, sql),
            Effect.matchCauseEffect({
              onFailure: (cause) => Effect.succeed(toolResponse(failureMessage(cause), true)),
              onSuccess: (result) => Effect.succeed(toolResponse(result, false)),
            }),
          );
        }),
    });
  });
