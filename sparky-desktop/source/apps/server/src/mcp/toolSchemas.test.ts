import { expect, it } from "@effect/vitest";
import * as Context from "effect/Context";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { McpSchema, Tool } from "effect/unstable/ai";

import { ExternalMcpToolkit } from "./toolkits/externalMcpTools.ts";
import { HtmlRenderTool } from "./toolkits/htmlRender.ts";
import { ComputerUseToolkit } from "./toolkits/computerUseTools.ts";
import { PluginToolkit } from "./toolkits/plugins/tools.ts";
import {
  PreviewSnapshotTool,
  PreviewStandardToolkit,
} from "./toolkits/preview/tools.ts";
import { HeartbeatTools } from "./toolkits/heartbeats/tools.ts";
import { ThreadTools } from "./toolkits/threads/tools.ts";
import { UiCustomizationToolkit } from "./toolkits/uiCustomizationTools.ts";

// Every tool the Sparky MCP server registers in McpHttpServer.ts. Tool listing
// serialises all of them together, so one bad schema hides every tool.
const registeredTools = (): ReadonlyArray<Tool.Any> => {
  const tools: Array<Tool.Any> = [];
  for (const toolkit of [
    ExternalMcpToolkit,
    ComputerUseToolkit,
    PluginToolkit,
    UiCustomizationToolkit,
    PreviewStandardToolkit,
  ]) {
    tools.push(...Object.values(toolkit.tools));
  }
  tools.push(HtmlRenderTool, PreviewSnapshotTool, ...ThreadTools, ...HeartbeatTools);
  return tools;
};

it("registers tools with unique names", () => {
  const names = registeredTools().map((tool) => tool.name);
  expect(new Set(names).size).toBe(names.length);
});

it("gives every registered tool a JSON schema with a top-level object type", () => {
  for (const tool of registeredTools()) {
    const schema = Tool.getJsonSchema(tool) as { readonly type?: unknown };
    expect(schema.type, `schema of ${tool.name}`).toBe("object");
    expect(() => JSON.stringify(schema), `serialising ${tool.name}`).not.toThrow();
  }
});

// Mirrors how McpHttpServer.registerThreadTools/addTool builds each tool, then
// encodes the same ListToolsResult that tools/list returns. Any failure here is
// the failure that makes every Sparky tool disappear at once.
const toListedTool = (tool: Tool.Any) =>
  new McpSchema.Tool({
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
  });

it("encodes the full tools/list result for every registered tool", () => {
  const result = new McpSchema.ListToolsResult({
    tools: registeredTools().map(toListedTool),
  });
  expect(() => Schema.encodeUnknownSync(McpSchema.ListToolsResult)(result)).not.toThrow();
});

it("includes the Commander thread tools and the UI customization tools", () => {
  const names = new Set(registeredTools().map((tool) => tool.name));
  for (const name of [
    "sparky_threads_list",
    "sparky_thread_create",
    "sparky_thread_message",
    "sparky_ui_get",
    "sparky_ui_update",
    "sparky_ui_restore",
  ]) {
    expect(names.has(name), `${name} is registered`).toBe(true);
  }
});
