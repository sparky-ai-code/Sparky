// @effect-diagnostics nodeBuiltinImport:off globalFetch:off globalTimers:off - Stdio MCP servers are local child processes and HTTP MCP is a Node boundary.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, extname, isAbsolute, join } from "node:path";

import type { McpServerConfig } from "@sparky/contracts";

type JsonRpcResponse = {
  readonly result?: Record<string, unknown>;
  readonly error?: { readonly message?: string };
};

const STDIO_REQUEST_TIMEOUT_MS = 20_000;
const NEWLINE = String.fromCharCode(10);

async function readSseData(response: Response): Promise<string> {
  if (!response.body) throw new Error("MCP server returned an empty event stream.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const boundary = buffer.search(/\r?\n\r?\n/u);
      if (boundary >= 0) {
        const event = buffer.slice(0, boundary);
        const data = event
          .split(/\r?\n/u)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trim())
          .join("\n");
        if (data) return data;
        buffer = buffer.slice(boundary).replace(/^\r?\n\r?\n/u, "");
      }
      if (done) break;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  throw new Error("MCP server event stream did not contain a response.");
}

async function send(
  config: McpServerConfig,
  sessionId: string | undefined,
  payload: Record<string, unknown>,
): Promise<{ readonly response: JsonRpcResponse | null; readonly sessionId?: string }> {
  const headers: Record<string, string> = {
    accept: "application/json, text/event-stream",
    "content-type": "application/json",
  };
  if (sessionId) headers["mcp-session-id"] = sessionId;
  if (config.authorizationToken) headers.authorization = `Bearer ${config.authorizationToken}`;
  const response = await fetch(config.url, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok && response.status !== 202) {
    throw new Error(`MCP server ${config.name} returned HTTP ${response.status}.`);
  }
  const nextSessionId = response.headers.get("mcp-session-id") ?? sessionId;
  if (response.status === 202 || response.status === 204) {
    return { response: null, ...(nextSessionId ? { sessionId: nextSessionId } : {}) };
  }
  const data = response.headers.get("content-type")?.includes("text/event-stream")
    ? await readSseData(response)
    : await response.text();
  if (!data) throw new Error(`MCP server ${config.name} returned an empty response.`);
  let parsed: JsonRpcResponse;
  try {
    parsed = JSON.parse(data) as JsonRpcResponse;
  } catch {
    throw new Error(`MCP server ${config.name} returned an invalid JSON-RPC response.`);
  }
  if (parsed.error)
    throw new Error(parsed.error.message ?? `MCP server ${config.name} returned an error.`);
  return { response: parsed, ...(nextSessionId ? { sessionId: nextSessionId } : {}) };
}

async function initialize(config: McpServerConfig): Promise<string | undefined> {
  const initialized = await send(config, undefined, {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "Sparky", version: "1.0.0" },
    },
  });
  await send(config, initialized.sessionId, {
    jsonrpc: "2.0",
    method: "notifications/initialized",
  });
  return initialized.sessionId;
}

type StdioRequest = (method: string, params?: Record<string, unknown>) => Promise<unknown>;

/**
 * Resolves a stdio command to a native executable that can be spawned without a shell.
 *
 * Windows `.cmd` and `.bat` shims (such as `npx`) are not supported: running them needs
 * `cmd.exe`, which would interpret agent-supplied arguments as shell syntax. Point the
 * server at `node.exe` and the package entry script instead.
 */
export function resolveStdioExecutable(command: string, platform = process.platform): string {
  if (platform !== "win32") return command;
  const hasPath = isAbsolute(command) || command.includes("/") || command.includes("\\");
  const directories = hasPath ? [""] : (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  for (const directory of directories) {
    const candidate = hasPath ? command : join(directory, command);
    if (extname(candidate).toLowerCase() === ".exe") {
      if (existsSync(candidate)) return candidate;
    } else if (!extname(candidate) && existsSync(`${candidate}.exe`)) {
      return `${candidate}.exe`;
    }
  }
  throw new Error(
    `Cannot start '${command}': only .exe programs are supported on Windows. For an npm package, use the full path to node.exe with the package's entry script as the first argument.`,
  );
}

/**
 * Runs `run` against a local stdio MCP server. The server is spawned for the duration
 * of the call (the same one-shot model as HTTP), initialized, and killed afterwards.
 * No shell is involved, so arguments reach the server exactly as configured.
 */
async function withStdioSession<T>(
  config: McpServerConfig,
  run: (request: StdioRequest) => Promise<T>,
): Promise<T> {
  if (!config.command) throw new Error(`MCP server ${config.name} has no command.`);
  const executable = resolveStdioExecutable(config.command);
  const child = spawn(executable, config.args, {
    stdio: ["pipe", "pipe", "pipe"],
    shell: false,
    windowsHide: true,
  });
  const pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  let nextId = 1;
  let buffer = "";
  let closed = false;

  const failAll = (error: Error) => {
    closed = true;
    for (const entry of pending.values()) entry.reject(error);
    pending.clear();
  };

  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    buffer += chunk;
    let newline = buffer.indexOf(NEWLINE);
    while (newline >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf(NEWLINE);
      if (!line) continue;
      let message: unknown;
      try {
        message = JSON.parse(line);
      } catch {
        continue; // Non-JSON lines are server logs written to stdout; ignore them.
      }
      if (typeof message !== "object" || message === null) continue;
      const record = message as { id?: unknown; result?: unknown; error?: { message?: string } };
      if (typeof record.id !== "number") continue;
      const entry = pending.get(record.id);
      if (!entry) continue;
      pending.delete(record.id);
      if (record.error) {
        entry.reject(
          new Error(record.error.message ?? `MCP server ${config.name} returned an error.`),
        );
      } else {
        entry.resolve(record.result ?? null);
      }
    }
  });
  child.stderr.resume();
  // Stream errors (for example writing to a child that already closed stdin) must not
  // crash the host process; they fail the outstanding requests instead.
  child.stdin.on("error", (error) =>
    failAll(new Error(`MCP server ${config.name} stopped accepting input: ${error.message}`)),
  );
  child.on("error", (error) =>
    failAll(new Error(`MCP server ${config.name} could not start: ${error.message}`)),
  );
  // 'close' fires after stdout has drained, so a final response is still delivered.
  child.on("close", (code, signal) =>
    failAll(
      new Error(
        `MCP server ${config.name} exited (${signal ? `signal ${signal}` : `code ${code ?? "unknown"}`}).`,
      ),
    ),
  );

  const request: StdioRequest = (method, params) =>
    new Promise((resolve, reject) => {
      if (closed) return reject(new Error(`MCP server ${config.name} is not running.`));
      const id = nextId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`MCP server ${config.name} did not respond to ${method}.`));
      }, STDIO_REQUEST_TIMEOUT_MS);
      pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      child.stdin.write(
        `${JSON.stringify({ jsonrpc: "2.0", id, method, params: params ?? {} })}${NEWLINE}`,
      );
    });

  try {
    await request("initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "Sparky", version: "1.0.0" },
    });
    if (!closed) {
      child.stdin.write(
        `${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}${NEWLINE}`,
      );
    }
    return await run(request);
  } finally {
    closed = true;
    child.stdin.end();
    child.kill();
  }
}

async function listStdioTools(request: StdioRequest): Promise<unknown[]> {
  const tools: unknown[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 50; page += 1) {
    const result = (await request("tools/list", cursor ? { cursor } : {})) as {
      tools?: unknown;
      nextCursor?: unknown;
    } | null;
    if (Array.isArray(result?.tools)) tools.push(...result.tools);
    if (typeof result?.nextCursor !== "string" || !result.nextCursor) return tools;
    cursor = result.nextCursor;
  }
  throw new Error("MCP server returned too many tool pages.");
}

export async function listExternalMcpTools(config: McpServerConfig): Promise<unknown> {
  if (config.transport === "stdio") {
    return withStdioSession(config, listStdioTools);
  }
  const sessionId = await initialize(config);
  const tools: unknown[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 50; page += 1) {
    const { response } = await send(config, sessionId, {
      jsonrpc: "2.0",
      id: page + 2,
      method: "tools/list",
      params: cursor ? { cursor } : {},
    });
    const result = response?.result;
    if (Array.isArray(result?.tools)) tools.push(...result.tools);
    if (typeof result?.nextCursor !== "string" || !result.nextCursor) return tools;
    cursor = result.nextCursor;
  }
  throw new Error(`MCP server ${config.name} returned too many tool pages.`);
}

export async function callExternalMcpTool(
  config: McpServerConfig,
  toolName: string,
  arguments_: Record<string, unknown>,
): Promise<unknown> {
  if (config.transport === "stdio") {
    return withStdioSession(config, (request) =>
      request("tools/call", { name: toolName, arguments: arguments_ }),
    );
  }
  const sessionId = await initialize(config);
  const { response } = await send(config, sessionId, {
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { name: toolName, arguments: arguments_ },
  });
  return response?.result ?? null;
}
