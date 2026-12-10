import { describe, expect, it } from "vite-plus/test";

import { makeCommanderRunPrompt } from "./commanderPromptBinding.ts";

describe("makeCommanderRunPrompt", () => {
  it("refuses a non-Sparky model loudly instead of guessing", async () => {
    const runPrompt = makeCommanderRunPrompt({
      modelSelection: { instanceId: "claudeAgent", model: "claude-haiku-5-5" } as never,
      cwd: "/tmp",
      binaryPath: "sparky",
      environment: {},
    });
    await expect(runPrompt("check")).rejects.toThrow();
  });
});
