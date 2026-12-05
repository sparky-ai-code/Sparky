import { describe, expect, it } from "vite-plus/test";

import { buildJudgePrompt, makeOutputJudge, parseJudgeVerdict } from "./outputJudge.ts";

describe("parseJudgeVerdict", () => {
  it("reads a bare verdict", () => {
    expect(parseJudgeVerdict('{"matches": true}')).toEqual({ matchesGoal: true });
    expect(parseJudgeVerdict('{"matches": false}')).toEqual({ matchesGoal: false });
  });

  it("reads a verdict wrapped in other text", () => {
    expect(parseJudgeVerdict('Sure. {"matches": true} Done.')).toEqual({ matchesGoal: true });
  });

  it("throws when there is no usable verdict", () => {
    expect(() => parseJudgeVerdict("I am not sure")).toThrow();
    expect(() => parseJudgeVerdict('{"matches": "yes"}')).toThrow();
    expect(() => parseJudgeVerdict("{broken")).toThrow();
  });
});

describe("makeOutputJudge", () => {
  it("sends the goal and output in the prompt and returns the verdict", async () => {
    let sent = "";
    const judge = makeOutputJudge(async (prompt) => {
      sent = prompt;
      return '{"matches": true}';
    });
    const verdict = await judge({ goal: "three bullets", output: "- a" });
    expect(verdict).toEqual({ matchesGoal: true });
    expect(sent).toContain("three bullets");
    expect(sent).toContain("- a");
  });

  it("truncates very long output before judging", () => {
    const prompt = buildJudgePrompt({ goal: "g", output: "x".repeat(25_000) });
    expect(prompt).toContain("[output truncated]");
    expect(prompt.length).toBeLessThan(21_000);
  });
});
