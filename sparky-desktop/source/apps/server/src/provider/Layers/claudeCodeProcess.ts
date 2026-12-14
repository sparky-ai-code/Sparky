// @effect-diagnostics nodeBuiltinImport:off
import { execFile, spawn } from "node:child_process";
import { statSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join, win32 } from "node:path";
import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import type { ChatAttachment, ThreadTokenUsageSnapshot } from "@sparky/contracts";
import { usageIdentifier } from "@sparky/shared/modelApiPricing";

import {
  appendAttachmentReferences,
  describeReferenceAttachments,
  resolveAttachmentPath,
} from "../../attachmentStore.ts";

export type ClaudeJson = Record<string, unknown>;
export type ClaudeInputBlock =
  | { readonly type: "text"; readonly text: string }
  | {
      readonly type: "image";
      readonly source: {
        readonly type: "base64";
        readonly media_type: string;
        readonly data: string;
      };
    };

export interface ClaudeExecutable {
  readonly binaryPath: string;
  readonly environment: NodeJS.ProcessEnv;
}

/** Resolve Claude Code from PATH first, then common native-install locations. */
export function findClaudeExecutable(
  environment: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
  home = environment.USERPROFILE?.trim() || environment.HOME?.trim() || homedir(),
): string | undefined {
  const pathApi = platform === "win32" ? win32 : { join };
  const pathEntries = (environment.PATH ?? environment.Path ?? environment.path ?? "")
    .split(platform === "win32" ? ";" : delimiter)
    .map((entry) => entry.trim().replace(/^"|"$/gu, ""))
    .filter(Boolean);
  const binaryNames = platform === "win32" ? ["claude.exe"] : ["claude"];
  const candidates = pathEntries.flatMap((entry) =>
    binaryNames.map((name) => pathApi.join(entry, name)),
  );
  const localData = environment.LOCALAPPDATA?.trim();
  candidates.push(
    ...(platform === "win32"
      ? [
          pathApi.join(home, ".local", "bin", "claude.exe"),
          pathApi.join(home, ".claude", "local", "claude.exe"),
          ...(localData ? [pathApi.join(localData, "Programs", "Claude Code", "claude.exe")] : []),
        ]
      : [
          pathApi.join(home, ".local", "bin", "claude"),
          pathApi.join(home, ".claude", "local", "claude"),
        ]),
  );
  const seen = new Set<string>();
  return candidates.find((candidate) => {
    const key = platform === "win32" ? candidate.toLowerCase() : candidate;
    if (seen.has(key)) return false;
    seen.add(key);
    try {
      return statSync(candidate).isFile();
    } catch {
      return false;
    }
  });
}

/**
 * Resolve the standard executable aliases to a discovered absolute path.
 * Windows users commonly configure `claude.exe`, while the default config
 * uses `claude`; both should benefit from the same PATH and install-location
 * detection instead of relying on the process PATH at launch time.
 */
export function resolveClaudeExecutablePath(
  configuredBinary: string,
  environment: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
  home = environment.USERPROFILE?.trim() || environment.HOME?.trim() || homedir(),
): string | undefined {
  const command = configuredBinary.trim().toLowerCase();
  const isDefaultAlias =
    platform === "win32" ? command === "claude" || command === "claude.exe" : command === "claude";
  return isDefaultAlias ? findClaudeExecutable(environment, platform, home) : undefined;
}

export function parseClaudeLaunchArgs(value: string): ReadonlyArray<string> {
  const args: string[] = [];
  let token = "";
  let quote: "'" | '"' | undefined;
  let escaped = false;
  let started = false;
  for (const character of value) {
    if (escaped) {
      token += character;
      escaped = false;
      started = true;
    } else if (character === "\\" && quote !== "'") {
      escaped = true;
      started = true;
    } else if (quote) {
      if (character === quote) quote = undefined;
      else token += character;
    } else if (character === "'" || character === '"') {
      quote = character;
      started = true;
    } else if (/\s/u.test(character)) {
      if (started) args.push(token);
      token = "";
      started = false;
    } else {
      token += character;
      started = true;
    }
  }
  if (escaped || quote)
    throw new Error("Claude Code launch arguments contain an unmatched quote or escape.");
  if (started) args.push(token);
  return args;
}

export function asClaudeJson(value: unknown): ClaudeJson | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as ClaudeJson)
    : undefined;
}

export async function loadClaudeInput(
  text: string,
  attachments: ReadonlyArray<ChatAttachment>,
  attachmentsDir: string,
): Promise<ReadonlyArray<ClaudeInputBlock>> {
  const content: ClaudeInputBlock[] = [];
  // Files and folders reach Claude Code as paths in the text, which its tools can read.
  // A missing one fails the turn before Claude Code starts.
  for (const attachment of attachments) {
    if (attachment.type === "image") continue;
    const location =
      attachment.type === "folder"
        ? attachment.path
        : resolveAttachmentPath({ attachmentsDir, attachment });
    const exists = location
      ? await stat(location).then(
          () => true,
          () => false,
        )
      : false;
    if (!location || !exists) throw new Error(`Could not load attachment '${attachment.name}'.`);
  }
  const textWithReferences = appendAttachmentReferences(
    text,
    describeReferenceAttachments({ attachmentsDir, attachments }),
  );
  if (textWithReferences.trim()) content.push({ type: "text", text: textWithReferences });
  for (const attachment of attachments) {
    if (attachment.type !== "image") continue;
    if (!/^image\/(jpeg|png|gif|webp)$/u.test(attachment.mimeType)) {
      throw new Error(`Claude Code supports PNG, JPEG, GIF and WebP images: ${attachment.name}.`);
    }
    const path = resolveAttachmentPath({ attachmentsDir, attachment });
    const bytes = path ? await readFile(path).catch(() => undefined) : undefined;
    if (!bytes?.length) throw new Error(`Could not load image '${attachment.name}'.`);
    content.push({
      type: "image",
      source: { type: "base64", media_type: attachment.mimeType, data: bytes.toString("base64") },
    });
  }
  return content;
}

export function makeClaudeUserMessage(content: ReadonlyArray<ClaudeInputBlock>, sessionId = "") {
  return {
    type: "user",
    session_id: sessionId,
    parent_tool_use_id: null,
    message: { role: "user", content },
  };
}

export function probeClaude(
  executable: ClaudeExecutable,
  args: ReadonlyArray<string>,
  cwd: string,
  signal: AbortSignal,
) {
  return new Promise<{ readonly stdout: string; readonly ok: boolean }>((resolve) => {
    execFile(
      executable.binaryPath,
      [...args],
      {
        cwd,
        env: executable.environment,
        encoding: "utf8",
        timeout: 5_000,
        maxBuffer: 128 * 1024,
        windowsHide: true,
        signal,
      },
      (error, stdout) => resolve({ stdout, ok: error === null }),
    );
  });
}

/** The slice of a child process the session process relies on. Injectable for tests. */
export interface ClaudeChildProcess {
  readonly stdin: Writable;
  readonly stdout: Readable;
  readonly stderr: Readable;
  readonly exitCode: number | null;
  readonly signalCode: NodeJS.Signals | null;
  kill(): boolean;
  once(event: "error", listener: (error: Error) => void): unknown;
  once(event: "close", listener: (code: number | null) => void): unknown;
}

export type ClaudeSpawn = (
  command: string,
  args: ReadonlyArray<string>,
  options: { readonly cwd: string; readonly env: NodeJS.ProcessEnv },
) => ClaudeChildProcess;

const spawnClaudeChild: ClaudeSpawn = (command, args, options) =>
  spawn(command, [...args], {
    cwd: options.cwd,
    env: options.env,
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
  });

export interface ClaudeSessionProcess {
  /** Writes one JSONL frame to stdin. Returns false when the process can no longer take input. */
  readonly write: (value: ClaudeJson) => boolean;
  readonly isAlive: () => boolean;
  /** Stops the process. `onExit` is not called for a process stopped this way. */
  readonly kill: () => void;
}

/**
 * A long-lived Claude Code process for one conversation. Stdin stays open so
 * every user message, including one sent while Claude is still working, is
 * written to the same process. Every stdout frame is passed to `onFrame`,
 * including `result` frames: a `result` settles a turn but does not end the
 * process, and later frames (for example a background job reporting back) keep
 * arriving. `onExit` runs once if the process exits, fails to launch, or
 * produces unreadable output while it was not stopped through `kill`.
 */
export function startClaudeSessionProcess(
  options: ClaudeExecutable & {
    readonly cwd: string;
    readonly args: ReadonlyArray<string>;
    readonly spawnProcess?: ClaudeSpawn | undefined;
    readonly onFrame: (frame: ClaudeJson, write: (value: ClaudeJson) => boolean) => void;
    readonly onExit: (error: Error) => void;
  },
): ClaudeSessionProcess {
  const child = (options.spawnProcess ?? spawnClaudeChild)(
    options.binaryPath,
    [
      "--print",
      "--verbose",
      "--input-format",
      "stream-json",
      "--output-format",
      "stream-json",
      ...options.args,
    ],
    { cwd: options.cwd, env: options.environment },
  );
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  let alive = true;
  let stderr = "";
  const shutdown = () => {
    alive = false;
    lines.close();
    child.stdin.destroy();
    child.stdout.destroy();
    child.stderr.destroy();
    if (child.exitCode === null && child.signalCode === null) child.kill();
  };
  const fail = (error: Error) => {
    if (!alive) return;
    shutdown();
    options.onExit(error);
  };
  const write = (value: ClaudeJson) => {
    if (!alive || !child.stdin.writable) return false;
    child.stdin.write(`${JSON.stringify(value)}\n`);
    return true;
  };
  child.once("error", (error) => fail(new Error(`Could not launch Claude Code: ${error.message}`)));
  child.stdin.on("error", (error) => fail(error));
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    stderr = (stderr + chunk).slice(-2_048);
  });
  child.once("close", (code) =>
    fail(
      new Error(
        `Claude Code exited unexpectedly (${code ?? "signal"}).${stderr.trim() ? ` ${stderr.trim()}` : ""}`,
      ),
    ),
  );
  lines.on("line", (line) => {
    if (!alive || !line.trim()) return;
    try {
      const frame = asClaudeJson(JSON.parse(line));
      if (frame) options.onFrame(frame, write);
    } catch (error) {
      fail(new Error("Invalid Claude Code stream frame.", { cause: error }));
    }
  });
  write({
    type: "control_request",
    request: { subtype: "initialize", request_id: "sparky-init", sdk_mcp_servers: [] },
  });
  return {
    write,
    isAlive: () => alive,
    kill: () => {
      if (alive) shutdown();
    },
  };
}

/**
 * One-shot run of Claude Code's native JSONL protocol: the first `result` settles
 * it and the process is stopped. Used for text generation. Conversations use
 * `startClaudeSessionProcess`, which keeps the process alive across results.
 */
export function runClaudeProcess(
  options: ClaudeExecutable & {
    readonly cwd: string;
    readonly args: ReadonlyArray<string>;
    readonly content: ReadonlyArray<ClaudeInputBlock>;
    readonly sessionId?: string;
    readonly signal: AbortSignal;
    readonly onFrame?: (frame: ClaudeJson, write: (value: ClaudeJson) => void) => void;
  },
): Promise<ClaudeJson> {
  return new Promise((resolve, reject) => {
    if (options.signal.aborted) return reject(new Error("Claude Code was interrupted."));
    const child = spawn(
      options.binaryPath,
      [
        "--print",
        "--verbose",
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        ...options.args,
      ],
      {
        cwd: options.cwd,
        env: options.environment,
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    let settled = false;
    let stderr = "";
    const finish = (error: Error | null, frame?: ClaudeJson) => {
      if (settled) return;
      settled = true;
      options.signal.removeEventListener("abort", abort);
      lines.close();
      child.stdin.destroy();
      child.stdout.destroy();
      child.stderr.destroy();
      if (child.exitCode === null && child.signalCode === null) child.kill();
      if (error) reject(error);
      else if (frame) resolve(frame);
    };
    const abort = () => finish(new Error("Claude Code was interrupted."));
    const write = (value: ClaudeJson) => {
      if (!settled && child.stdin.writable) child.stdin.write(`${JSON.stringify(value)}\n`);
    };
    options.signal.addEventListener("abort", abort, { once: true });
    child.once("error", (error) =>
      finish(new Error(`Could not launch Claude Code: ${error.message}`)),
    );
    child.stdin.on("error", (error) => finish(error));
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-2_048);
    });
    child.once("close", (code) =>
      finish(
        new Error(
          `Claude Code exited without a result (${code ?? "signal"}).${stderr.trim() ? ` ${stderr.trim()}` : ""}`,
        ),
      ),
    );
    lines.on("line", (line) => {
      if (settled || !line.trim()) return;
      try {
        const frame = asClaudeJson(JSON.parse(line));
        if (!frame) return;
        if (frame.type === "result") finish(null, frame);
        else options.onFrame?.(frame, write);
      } catch (error) {
        finish(new Error("Invalid Claude Code stream frame.", { cause: error }));
      }
    });
    write({
      type: "control_request",
      request: { subtype: "initialize", request_id: "sparky-init", sdk_mcp_servers: [] },
    });
    write(makeClaudeUserMessage(options.content, options.sessionId));
    if (!options.onFrame) child.stdin.end();
  });
}

export function claudeResultError(frame: ClaudeJson): string | undefined {
  if (frame.subtype === "success" && frame.is_error !== true) return undefined;
  const errors = Array.isArray(frame.errors)
    ? frame.errors.filter((value): value is string => typeof value === "string").join("\n")
    : "";
  return (
    errors.trim() ||
    (typeof frame.result === "string" ? frame.result.trim() : "") ||
    "Claude Code could not complete the turn. Check its installation and sign-in."
  );
}

function claudeUsageCounts(value: unknown) {
  const usage = asClaudeJson(value);
  const count = (key: string): number => {
    const amount = usage?.[key];
    return typeof amount === "number" && Number.isFinite(amount) && amount > 0
      ? Math.round(amount)
      : 0;
  };
  return {
    input: count("input_tokens"),
    cacheCreation: count("cache_creation_input_tokens"),
    cacheRead: count("cache_read_input_tokens"),
    output: count("output_tokens"),
  };
}

/**
 * Prompt size of one Claude API request, read from an `assistant` frame. The last
 * request in a turn is the closest equivalent of Sparky's context-window usage.
 */
export function claudeRequestContextTokens(frame: ClaudeJson): number | undefined {
  const counts = claudeUsageCounts(asClaudeJson(frame.message)?.usage);
  const total = counts.input + counts.cacheCreation + counts.cacheRead;
  return total > 0 ? total : undefined;
}

// A session-wide or multi-model breakdown cannot identify the model of this turn.
// Only accept a single explicit model whose four counters match the turn exactly.
function reportedClaudeModel(frame: ClaudeJson, counts: ReturnType<typeof claudeUsageCounts>) {
  const models = asClaudeJson(frame.modelUsage);
  if (!models || Object.keys(models).length !== 1) return undefined;
  const [model] = Object.keys(models);
  if (!model || !/^claude-[a-z0-9.-]+$/iu.test(model)) return undefined;
  const row = asClaudeJson(models[model]);
  if (
    !row ||
    row.inputTokens !== counts.input ||
    row.outputTokens !== counts.output ||
    (row.cacheCreationInputTokens ?? 0) !== counts.cacheCreation ||
    (row.cacheReadInputTokens ?? 0) !== counts.cacheRead
  )
    return undefined;
  return usageIdentifier(model);
}

/**
 * Turn-level token totals and cost from a `result` frame. Totals are summed over
 * every request in the turn; cache writes are billed as input, and cache reads are
 * reported separately, matching the usage page's pricing model.
 */
export function claudeResultUsage(
  frame: ClaudeJson,
  contextTokens?: number,
): ThreadTokenUsageSnapshot | undefined {
  const counts = claudeUsageCounts(frame.usage);
  const inputTokens = counts.input + counts.cacheCreation;
  const usedTokens = inputTokens + counts.cacheRead + counts.output;
  if (usedTokens <= 0) return undefined;
  const reportedModel = reportedClaudeModel(frame, counts);
  const totalCostUsd =
    typeof frame.total_cost_usd === "number" &&
    Number.isFinite(frame.total_cost_usd) &&
    frame.total_cost_usd >= 0
      ? frame.total_cost_usd
      : undefined;
  return {
    ...(reportedModel ? { reportedModel } : {}),
    usedTokens: contextTokens ?? usedTokens,
    inputTokens,
    cachedInputTokens: counts.cacheRead,
    outputTokens: counts.output,
    lastUsedTokens: usedTokens,
    lastInputTokens: inputTokens,
    lastCachedInputTokens: counts.cacheRead,
    lastOutputTokens: counts.output,
    ...(totalCostUsd === undefined ? {} : { totalCostUsd }),
  };
}
