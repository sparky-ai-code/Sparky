import { describe, expect, it } from "vite-plus/test";

import { acpAdvertisedCommands, acpModelOption } from "./OpenCodeAdapter.ts";

describe("acpAdvertisedCommands", () => {
  it("keeps named commands with their description and input hint", () => {
    expect(
      acpAdvertisedCommands([
        { name: "connect", description: "Connect a provider", input: { hint: "provider" } },
        { name: "models" },
      ]),
    ).toEqual([
      { name: "connect", description: "Connect a provider", input: { hint: "provider" } },
      { name: "models" },
    ]);
  });

  it("skips entries without a usable name, and non-list values", () => {
    expect(acpAdvertisedCommands([null, { name: "  " }, { description: "no name" }, "undo"])).toEqual(
      [],
    );
    expect(acpAdvertisedCommands(undefined)).toEqual([]);
  });
});

describe("acpModelOption", () => {
  it("reads every model, including models inside groups", () => {
    expect(
      acpModelOption([
        {
          id: "model",
          category: "model",
          currentValue: "openai/gpt-5",
          options: [
            { value: "openai/gpt-5", name: "GPT-5" },
            {
              name: "Anthropic",
              options: [{ value: "anthropic/claude-sonnet", name: "Claude Sonnet" }],
            },
          ],
        },
      ]),
    ).toEqual({
      configId: "model",
      models: [
        { value: "openai/gpt-5", name: "GPT-5" },
        { value: "anthropic/claude-sonnet", name: "Claude Sonnet" },
      ],
      current: "openai/gpt-5",
    });
  });

  it("returns undefined when OpenCode reports no model option", () => {
    expect(acpModelOption([{ id: "mode", category: "mode" }])).toBeUndefined();
  });
});
