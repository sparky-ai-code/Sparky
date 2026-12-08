// @effect-diagnostics nodeBuiltinImport:off - Test fixtures use real files and processes.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "@effect/vitest";
import type { McpServerConfig } from "@sparky/contracts";

import {
  callExternalMcpTool,
  listExternalMcpTools,
  resolveStdioExecutable,
} from "./ExternalMcp.ts";

// A minimal newline-delimited JSON-RPC MCP server, run as a child process.
const FAKE_SERVER = `
const readline = require("node:readline");
const rl = readline.createInterface({ input: process.stdin });
const send = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
rl.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  if (message.method === "initialize") {
    send({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: "2025-03-26", capabilities: {} } });
  } else if (message.method === "tools/list") {
    process.stdout.write("null\\n");
    send({ jsonrpc: "2.0", id: message.id, result: { tools: [{ name: "echo" }] } });
  } else if (message.method === "tools/call") {
    send({ jsonrpc: "2.0", id: message.id, result: { content: [{ type: "text", text: message.params.arguments.text }] } });
  } else {
    send({ jsonrpc: "2.0", id: message.id, error: { message: "unknown method" } });
  }
});
`;

// The server script is written to a file so the command line has no line breaks.
const serverDir = mkdtempSync(join(tmpdir(), "sparky-mcp-test-"));
const serverScript = join(serverDir, "fake-mcp-server.cjs");
writeFileSync(serverScript, FAKE_SERVER);

const stdioConfig: McpServerConfig = {
  id: "stdio-test",
  name: "fake",
  transport: "stdio",
  url: "",
  command: process.execPath,
  args: [serverScript],
  authorizationToken: "",
  authorizationTokenRedacted: false,
  enabled: true,
};

it("lists and calls tools on a stdio MCP server", { timeout: 30_000 }, async () => {
  const tools = await listExternalMcpTools(stdioConfig);
  expect(tools).toEqual([{ name: "echo" }]);

  const result = await callExternalMcpTool(stdioConfig, "echo", { text: "hello" });
  expect(result).toEqual({ content: [{ type: "text", text: "hello" }] });
});

it("ignores a JSON null line on stdout without crashing", { timeout: 30_000 }, async () => {
  const tools = await listExternalMcpTools(stdioConfig);
  expect(tools).toEqual([{ name: "echo" }]);
});

it("resolves Windows stdio commands to .exe only, never .cmd shims", () => {
  expect(resolveStdioExecutable("node", "linux")).toBe("node");
  expect(resolveStdioExecutable(process.execPath, "win32")).toBe(process.execPath);
  expect(() => resolveStdioExecutable("sparky-missing-command-xyz", "win32")).toThrow(
    /only .exe programs/u,
  );
});

it("reports a stdio server that cannot start", { timeout: 30_000 }, async () => {
  await expect(
    listExternalMcpTools({ ...stdioConfig, command: "sparky-missing-command-xyz", args: [] }),
  ).rejects.toThrow(/could not start|exited|Cannot start/u);
});
