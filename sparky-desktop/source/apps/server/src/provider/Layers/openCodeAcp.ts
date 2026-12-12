// @effect-diagnostics nodeBuiltinImport:off globalTimers:off
/**
 * Minimal JSON-RPC 2.0 client for the Agent Client Protocol (ACP) over stdio.
 *
 * OpenCode is started as `opencode acp`. Each message is one JSON object per
 * line. The client sends requests and notifications, matches responses by id,
 * and answers requests the agent sends (such as `session/request_permission`).
 */
import * as NodeChildProcess from "node:child_process";
import * as NodeReadline from "node:readline";
import { resolveSpawnCommand } from "@sparky/shared/shell";
import * as Effect from "effect/Effect";

export const ACP_PROTOCOL_VERSION = 1;

/** Capabilities Sparky offers. Sparky does not serve the agent's file or terminal requests. */
export const ACP_CLIENT_CAPABILITIES = {
  fs: { readTextFile: false, writeTextFile: false },
  terminal: false,
} as const;

export type AcpJsonRpcId = number | string;

export interface AcpJsonRpcError {
  readonly code?: number;
  readonly message: string;
  readonly data?: unknown;
}

/**
 * The provider's own detail from a JSON-RPC error's `data`, when it has one. Returns
 * undefined when the error carries no text beyond its generic message.
 */
export function acpErrorDetail(error: AcpJsonRpcError): string | undefined {
  const data: unknown = error.data;
  const record = data && typeof data === "object" ? (data as Record<string, unknown>) : undefined;
  const candidates: unknown[] =
    typeof data === "string" ? [data] : [record?.message, record?.details, record?.detail];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim() && candidate.trim() !== error.message) {
      return candidate.trim();
    }
  }
  return undefined;
}

export class AcpRequestError extends Error {
  readonly rpcError: AcpJsonRpcError;
  readonly method: string;
  constructor(method: string, rpcError: AcpJsonRpcError) {
    const detail = acpErrorDetail(rpcError);
    super(`${method} failed: ${rpcError.message}${detail ? ` (${detail})` : ""}`);
    this.method = method;
    this.rpcError = rpcError;
  }
}

export interface AcpProcessOptions {
  readonly binaryPath: string;
  readonly args?: ReadonlyArray<string>;
  readonly cwd: string;
  readonly environment: NodeJS.ProcessEnv;
  /** Agent notifications (no id), such as `session/update`. */
  readonly onNotification: (method: string, params: unknown) => void;
  /** Agent requests (with id). Resolve with the result, or reject to send a JSON-RPC error. */
  readonly onRequest: (method: string, params: unknown) => Promise<unknown>;
  /** Called once when the process exits or fails to start. */
  readonly onExit: (error: Error) => void;
}

export interface AcpProcess {
  readonly request: <T = unknown>(method: string, params: unknown, timeoutMs?: number) => Promise<T>;
  readonly notify: (method: string, params: unknown) => boolean;
  readonly isAlive: () => boolean;
  /** Closes stdin, then kills the process. Pending requests reject. */
  readonly kill: () => void;
}

interface PendingRequest {
  readonly method: string;
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: Error) => void;
  readonly timer: ReturnType<typeof setTimeout> | undefined;
}

const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;

export function startAcpProcess(options: AcpProcessOptions): AcpProcess {
  const args = options.args ?? ["acp"];
  const spawnCommand = Effect.runSync(resolveSpawnCommand(options.binaryPath, [...args]));
  const child = NodeChildProcess.spawn(spawnCommand.command, spawnCommand.args, {
    cwd: options.cwd,
    shell: spawnCommand.shell,
    stdio: ["pipe", "pipe", "pipe"],
    env: options.environment,
  });
  const pending = new Map<AcpJsonRpcId, PendingRequest>();
  let nextId = 1;
  let closed = false;
  let exitReported = false;

  const failAll = (error: Error) => {
    closed = true;
    for (const [id, request] of pending) {
      if (request.timer) clearTimeout(request.timer);
      request.reject(error);
      pending.delete(id);
    }
  };
  const reportExit = (error: Error) => {
    failAll(error);
    if (exitReported) return;
    exitReported = true;
    options.onExit(error);
  };

  const write = (message: Record<string, unknown>): boolean => {
    if (closed || !child.stdin.writable) return false;
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
    return true;
  };

  const handleLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let message: {
      id?: AcpJsonRpcId;
      method?: string;
      params?: unknown;
      result?: unknown;
      error?: AcpJsonRpcError;
    };
    try {
      message = JSON.parse(trimmed);
    } catch {
      // Non-protocol output (for example a banner) is ignored.
      return;
    }
    if (typeof message.method === "string") {
      if (message.id !== undefined) {
        // An agent request: answer it with its result or an error.
        const id = message.id;
        options.onRequest(message.method, message.params).then(
          (result) => write({ id, result: result ?? null }),
          (error: unknown) =>
            write({
              id,
              error: {
                code: -32603,
                message: error instanceof Error ? error.message : String(error),
              },
            }),
        );
        return;
      }
      options.onNotification(message.method, message.params);
      return;
    }
    if (message.id === undefined) return;
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    if (request.timer) clearTimeout(request.timer);
    if (message.error) {
      request.reject(new AcpRequestError(request.method, message.error));
    } else {
      request.resolve(message.result);
    }
  };

  const stdout = NodeReadline.createInterface({ input: child.stdout });
  stdout.on("line", handleLine);
  // stderr is drained so a chatty process cannot block on a full pipe.
  const stderr = NodeReadline.createInterface({ input: child.stderr });
  stderr.on("line", () => undefined);

  child.on("error", (error) => reportExit(error));
  child.on("exit", (code, signal) =>
    reportExit(
      new Error(`OpenCode exited (code=${String(code)}, signal=${String(signal)}) before responding.`),
    ),
  );

  return {
    request: <T = unknown>(method: string, params: unknown, timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS) =>
      new Promise<T>((resolve, reject) => {
        if (closed) {
          reject(new Error(`OpenCode is not running; cannot send ${method}.`));
          return;
        }
        const id = nextId++;
        // A timeout of 0 waits indefinitely, which long prompt turns need.
        const timer =
          timeoutMs > 0
            ? setTimeout(() => {
                pending.delete(id);
                reject(new Error(`Timed out waiting for ${method} after ${timeoutMs}ms.`));
              }, timeoutMs)
            : undefined;
        pending.set(id, {
          method,
          resolve: (value) => resolve(value as T),
          reject,
          timer,
        });
        if (!write({ id, method, params })) {
          pending.delete(id);
          if (timer) clearTimeout(timer);
          reject(new Error(`Could not write ${method} to OpenCode.`));
        }
      }),
    notify: (method, params) => write({ method, params }),
    isAlive: () => !closed && child.exitCode === null && child.signalCode === null,
    kill: () => {
      if (closed) return;
      closed = true;
      try {
        child.stdin.end();
      } catch {
        // stdin may already be closed.
      }
      child.kill();
      failAll(new Error("OpenCode was stopped."));
    },
  };
}

/** Text of an ACP content block, or undefined for other block types. */
export function acpTextOf(block: unknown): string | undefined {
  if (!block || typeof block !== "object") return undefined;
  const record = block as { type?: unknown; text?: unknown };
  return record.type === "text" && typeof record.text === "string" ? record.text : undefined;
}
