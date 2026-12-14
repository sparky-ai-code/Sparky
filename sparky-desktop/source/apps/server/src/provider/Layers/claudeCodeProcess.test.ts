// @effect-diagnostics nodeBuiltinImport:off
import { afterEach, describe, expect, it } from "vite-plus/test";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import {
  claudeRequestContextTokens,
  claudeResultUsage,
  findClaudeExecutable,
  resolveClaudeExecutablePath,
} from "./claudeCodeProcess.ts";

const temporaryDirectories: string[] = [];

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    NodeFS.rmSync(directory, { recursive: true, force: true });
  }
});

function makeHome(): string {
  const home = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "sparky-claude-detect-"));
  temporaryDirectories.push(home);
  return home;
}

describe("Claude Code token usage", () => {
  it("maps the result usage block to turn totals and the reported cost", () => {
    expect(
      claudeResultUsage(
        {
          type: "result",
          usage: {
            input_tokens: 100,
            cache_creation_input_tokens: 20,
            cache_read_input_tokens: 300,
            output_tokens: 40,
          },
          total_cost_usd: 0.0123,
        },
        250,
      ),
    ).toEqual({
      usedTokens: 250,
      inputTokens: 120,
      cachedInputTokens: 300,
      outputTokens: 40,
      lastUsedTokens: 460,
      lastInputTokens: 120,
      lastCachedInputTokens: 300,
      lastOutputTokens: 40,
      totalCostUsd: 0.0123,
    });
  });

  it("accepts one provider model only when all Claude request counters reconcile", () => {
    const usage = {
      input_tokens: 100,
      output_tokens: 40,
      cache_creation_input_tokens: 5,
      cache_read_input_tokens: 300,
    };
    const row = {
      inputTokens: 100,
      outputTokens: 40,
      cacheCreationInputTokens: 5,
      cacheReadInputTokens: 300,
    };
    const model = "claude-sonnet-4-6";
    expect(claudeResultUsage({ usage, modelUsage: { [model]: row } })).toMatchObject({
      reportedModel: model,
      lastInputTokens: 105,
      lastCachedInputTokens: 300,
    });
    for (const modelUsage of [
      { [model]: row, "claude-haiku-4-5": row },
      { [model]: { ...row, inputTokens: 500 } },
      { [model]: { ...row, cacheCreationInputTokens: 0 } },
      { [model]: { ...row, cacheReadInputTokens: 250 } },
      { [model]: { ...row, outputTokens: 25 } },
      { "https://private.invalid/token": row },
    ]) {
      expect(claudeResultUsage({ usage, modelUsage })?.reportedModel).toBeUndefined();
    }
    expect(claudeResultUsage({ usage, model })?.reportedModel).toBeUndefined();
  });

  it("uses the turn total as the context size when no request reported one", () => {
    expect(
      claudeResultUsage({ type: "result", usage: { input_tokens: 5, output_tokens: 7 } }),
    ).toMatchObject({ usedTokens: 12, lastUsedTokens: 12 });
  });

  it("reports nothing for a result without token usage", () => {
    expect(claudeResultUsage({ type: "result" })).toBeUndefined();
  });

  it("reads the prompt size of an assistant request", () => {
    expect(
      claudeRequestContextTokens({
        type: "assistant",
        message: {
          usage: {
            input_tokens: 3,
            cache_creation_input_tokens: 10,
            cache_read_input_tokens: 500,
            output_tokens: 9,
          },
        },
      }),
    ).toBe(513);
    expect(claudeRequestContextTokens({ type: "assistant", message: { content: [] } })).toBe(
      undefined,
    );
  });
});

describe("findClaudeExecutable", () => {
  it("prefers a Claude executable on PATH", () => {
    const home = makeHome();
    const bin = NodePath.join(home, "bin");
    NodeFS.mkdirSync(bin);
    const executable = NodePath.join(bin, "claude");
    NodeFS.writeFileSync(executable, "");

    expect(findClaudeExecutable({ PATH: bin, HOME: home }, "linux", home)).toBe(executable);
  });

  it("uses the native Windows executable name", () => {
    if (process.platform !== "win32") return;
    const home = makeHome();
    const bin = NodePath.join(home, "bin");
    NodeFS.mkdirSync(bin);
    const executable = NodePath.join(bin, "claude.exe");
    NodeFS.writeFileSync(executable, "");

    expect(findClaudeExecutable({ PATH: bin, USERPROFILE: home }, "win32", home)).toBe(executable);
  });

  it("resolves the Windows executable alias from native install locations", () => {
    if (process.platform !== "win32") return;
    const home = makeHome();
    const bin = NodePath.win32.join(home, ".local", "bin");
    NodeFS.mkdirSync(bin, { recursive: true });
    const executable = NodePath.win32.join(bin, "claude.exe");
    NodeFS.writeFileSync(executable, "");

    expect(resolveClaudeExecutablePath("claude.exe", { USERPROFILE: home }, "win32", home)).toBe(
      executable,
    );
  });

  it("does not replace an explicitly configured custom executable", () => {
    const home = makeHome();
    expect(
      resolveClaudeExecutablePath("custom-claude", { HOME: home }, "linux", home),
    ).toBeUndefined();
  });

  it("finds a native install in the user's local bin directory", () => {
    const home = makeHome();
    const bin = NodePath.join(home, ".local", "bin");
    NodeFS.mkdirSync(bin, { recursive: true });
    const executable = NodePath.join(bin, "claude");
    NodeFS.writeFileSync(executable, "");

    expect(findClaudeExecutable({ PATH: "", HOME: home }, "linux", home)).toBe(executable);
  });

  it("returns no path when Claude is not installed in known locations", () => {
    const home = makeHome();

    expect(findClaudeExecutable({ PATH: "", HOME: home }, "linux", home)).toBeUndefined();
  });
});
