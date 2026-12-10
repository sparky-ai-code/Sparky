// @effect-diagnostics nodeBuiltinImport:off - Test reads Node path helpers for the installed skill.
import { describe, expect, it } from "vite-plus/test";

import { ThreadTools } from "../../mcp/toolkits/threads/tools.ts";
import { HtmlRenderTool } from "../../mcp/toolkits/htmlRender.ts";
import { join } from "node:path";

import {
  CLAUDE_SPARKY_PLUGIN_FILES,
  CLAUDE_SPARKY_MCP_SERVER_NAME,
  CLAUDE_SPARKY_SKILL_VERSION,
  buildClaudeSparkyInstructions,
  buildClaudeSparkyPluginFiles,
  claudeProviderMessageText,
  claudeSparkyArgs,
  claudeSparkyMcpConfig,
  claudeSparkyToolName,
  sparkyToolNameOf,
  splitClaudeAppendSystemPrompt,
} from "./claudeCodeSparky.ts";

const MCP = {
  endpoint: "http://127.0.0.1:43123/mcp",
  authorizationHeader: "Bearer secret-token",
};

describe("Claude Code Sparky skill and message marker", () => {
  it("installs a user-invocable skill with an explicit /Sparky-only activation rule", () => {
    const manifest = JSON.parse(CLAUDE_SPARKY_PLUGIN_FILES[".claude-plugin/plugin.json"] as string);
    const skill = CLAUDE_SPARKY_PLUGIN_FILES["skills/Sparky/SKILL.md"];
    expect(manifest.name).toBe("sparky");
    expect(skill).toContain("name: Sparky");
    expect(skill).toContain("user-invocable: true");
    expect(skill).toContain("exact trigger /Sparky");
    expect(skill).toContain("do not suggest Claude Code's built-in tools");
    expect(skill).toContain("mcp__sparky__*");
  });

  it("writes the resolved Commander memory path and a version marker into the installed skill", () => {
    const userDataDir = join("C:", "Users", "example", "AppData", "Roaming", "sparky", "userdata");
    const skill = buildClaudeSparkyPluginFiles({ userDataDir })["skills/Sparky/SKILL.md"];
    expect(skill).toContain("## Commander memory location");
    expect(skill).toContain(
      join(userDataDir, "commanders", "<commander-thread-id>", "Sparky-Commander.md"),
    );
    expect(skill).toContain(`version: ${CLAUDE_SPARKY_SKILL_VERSION}`);
    expect(skill).not.toContain("{{");
  });

  it("tells Claude to search instead of guessing when the userdata folder is unresolved", () => {
    const skill = buildClaudeSparkyPluginFiles({ userDataDir: undefined })[
      "skills/Sparky/SKILL.md"
    ];
    expect(skill).toContain("Search for Sparky-Commander.md under the Sparky userdata folder");
  });

  it("adds a provider-only marker without changing Sparky's original chat text", () => {
    const original = "Please use a Sparky tool.";
    expect(claudeProviderMessageText(original)).toBe(`${original}\n\n<!-- /Sparky -->`);
    expect(original).not.toContain("<!--");
  });
});

describe("claudeSparkyMcpConfig", () => {
  it("describes Sparky's HTTP server with the thread's bearer credential, and nothing else", () => {
    expect(JSON.parse(claudeSparkyMcpConfig(MCP))).toEqual({
      mcpServers: {
        sparky: {
          type: "http",
          url: "http://127.0.0.1:43123/mcp",
          headers: { Authorization: "Bearer secret-token" },
        },
      },
    });
  });
});

describe("Sparky tool names", () => {
  it("uses Claude Code's mcp__<server>__<tool> form and maps it back", () => {
    const name = claudeSparkyToolName({ name: "sparky_thread_create" });
    expect(name).toBe("mcp__sparky__sparky_thread_create");
    expect(sparkyToolNameOf(name)).toBe("sparky_thread_create");
  });

  it("does not claim tools from other MCP servers or built-in tools", () => {
    expect(sparkyToolNameOf("mcp__github__create_issue")).toBeUndefined();
    expect(sparkyToolNameOf("Bash")).toBeUndefined();
    expect(sparkyToolNameOf("mcp__sparky__")).toBeUndefined();
  });
});

describe("buildClaudeSparkyInstructions", () => {
  const withTools = buildClaudeSparkyInstructions({ mcp: true });

  it("says Claude runs inside Sparky and how its tools are named and called", () => {
    expect(withTools).toMatch(
      /running inside Sparky, a desktop app that hosts Claude Code threads/u,
    );
    expect(withTools).toContain(`MCP server "${CLAUDE_SPARKY_MCP_SERVER_NAME}"`);
    expect(withTools).toContain("mcp__sparky__<tool>");
    expect(withTools).toMatch(/arguments in its input schema/u);
    expect(withTools).toMatch(/Do not guess argument names/u);
  });

  it("lists every thread tool by the name the MCP server registers", () => {
    expect(ThreadTools.length).toBeGreaterThan(0);
    for (const tool of ThreadTools) {
      expect(withTools).toContain(claudeSparkyToolName(tool));
    }
    expect(withTools).toContain(claudeSparkyToolName(HtmlRenderTool));
  });

  it("explains how to start a thread using the real tool names", () => {
    expect(withTools).toMatch(/start a new Sparky thread/u);
    expect(withTools).toContain("sparky_thread_create");
    expect(withTools).toContain("initialMessage");
  });

  it("stays short", () => {
    expect(withTools.length).toBeLessThan(4_000);
  });

  it("only says where Claude runs when there are no Sparky tools", () => {
    const withoutTools = buildClaudeSparkyInstructions({ mcp: false });
    expect(withoutTools).toMatch(/running inside Sparky/u);
    expect(withoutTools).not.toContain("mcp__");
    expect(withoutTools).not.toContain("sparky_thread_create");
  });
});

describe("claudeSparkyArgs", () => {
  it("adds the MCP config and the instructions for a thread with a credential", () => {
    const args = claudeSparkyArgs({ mcp: MCP });
    expect(args).toEqual([
      "--mcp-config",
      claudeSparkyMcpConfig(MCP),
      "--append-system-prompt",
      buildClaudeSparkyInstructions({ mcp: true }),
    ]);
  });

  it("keeps the user's own MCP servers: it never sets --strict-mcp-config", () => {
    expect(claudeSparkyArgs({ mcp: MCP })).not.toContain("--strict-mcp-config");
  });

  it("adds the installed skill plugin before Sparky's instructions", () => {
    expect(claudeSparkyArgs({ mcp: undefined, pluginDir: "/state/sparky-plugin" })).toEqual([
      "--plugin-dir",
      "/state/sparky-plugin",
      "--append-system-prompt",
      buildClaudeSparkyInstructions({ mcp: false }),
    ]);
  });

  it("adds only the instructions without a credential", () => {
    expect(claudeSparkyArgs({ mcp: undefined })).toEqual([
      "--append-system-prompt",
      buildClaudeSparkyInstructions({ mcp: false }),
    ]);
  });

  it("puts the user's own appended prompt before Sparky's", () => {
    const args = claudeSparkyArgs({ mcp: undefined, userPrompt: "Be brief." });
    expect(args[1]).toBe(`Be brief.\n\n${buildClaudeSparkyInstructions({ mcp: false })}`);
  });
});

describe("splitClaudeAppendSystemPrompt", () => {
  it("leaves other launch arguments alone", () => {
    expect(splitClaudeAppendSystemPrompt(["--chrome", "--verbose"])).toEqual({
      args: ["--chrome", "--verbose"],
      prompt: undefined,
    });
  });

  it("takes the user's prompt out of both flag spellings", () => {
    expect(
      splitClaudeAppendSystemPrompt([
        "--chrome",
        "--append-system-prompt",
        "Be brief.",
        "--append-system-prompt=Use tabs.",
      ]),
    ).toEqual({ args: ["--chrome"], prompt: "Be brief.\n\nUse tabs." });
  });

  it("keeps a trailing flag that has no value", () => {
    expect(splitClaudeAppendSystemPrompt(["--append-system-prompt"])).toEqual({
      args: ["--append-system-prompt"],
      prompt: undefined,
    });
  });
});
