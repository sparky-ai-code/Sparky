import { expect, it } from "@effect/vitest";
import { Tool } from "effect/unstable/ai";

import { ExternalMcpToolkit } from "./toolkits/externalMcpTools.ts";
import { HtmlRenderTool } from "./toolkits/htmlRender.ts";
import { ComputerUseToolkit } from "./toolkits/computerUseTools.ts";
import { PluginToolkit } from "./toolkits/plugins/tools.ts";
import { PreviewToolkit, PreviewSnapshotTool } from "./toolkits/preview/tools.ts";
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
    PreviewToolkit,
    UiCustomizationToolkit,
  ]) {
    tools.push(...Object.values(toolkit.tools));
  }
  tools.push(HtmlRenderTool, PreviewSnapshotTool, ...ThreadTools);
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
