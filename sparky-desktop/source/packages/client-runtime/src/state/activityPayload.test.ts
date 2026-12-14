import { describe, expect, it } from "vite-plus/test";

import { extractToolCommand, stripTrailingExitCode } from "./activityPayload.ts";

describe("activity command previews", () => {
  it("prefers a usable item input over results, top-level commands and detail", () => {
    const preview = extractToolCommand({
      itemType: "command_execution",
      detail: "from detail",
      data: {
        item: {
          command: [null, " "],
          input: { command: ["cmd.exe", "/c", "echo hello"] },
          result: { command: "from result" },
        },
        command: "from data",
      },
    });
    expect(preview).toEqual({ command: "echo hello", rawCommand: 'cmd.exe /c "echo hello"' });
  });

  it("uses detail only for command executions, stripping a trailing exit code", () => {
    const detail = "echo hello <exited with exit code 12>";
    expect(extractToolCommand({ detail })).toEqual({ command: null, rawCommand: null });
    expect(extractToolCommand({ detail, itemType: "command_execution" })).toEqual({
      command: "echo hello",
      rawCommand: null,
    });
  });

  it("keeps a nonterminal exit marker and distinguishes empty output from a missing code", () => {
    const output = "line one <exited with exit code 1>\nline two";
    expect(stripTrailingExitCode(output)).toEqual({ output });
    expect(stripTrailingExitCode("<exited with exit code 0>")).toEqual({
      output: null,
      exitCode: 0,
    });
  });
});
