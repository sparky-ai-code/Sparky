import { describe, expect, it } from "vite-plus/test";

import { ThreadTools } from "../../mcp/toolkits/threads/tools.ts";
import { ReviewPullRequestTool } from "../../mcp/toolkits/pullRequestReview/tools.ts";
import { HtmlRenderTool } from "../../mcp/toolkits/htmlRender.ts";
import {
  CLAUDE_SPARKY_MCP_SERVER_NAME,
  buildClaudeSparkyInstructions,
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
    for (const tool of [ReviewPullRequestTool, HtmlRenderTool]) {
      expect(withTools).toContain(claudeSparkyToolName(tool));
    }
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
