import { describe, expect, it } from "vite-plus/test";

import {
  acpAdvertisedCommands,
  acpModelOption,
  acpModelSwitchTarget,
  acpOptionDescriptors,
} from "./OpenCodeAdapter.ts";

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

describe("acpOptionDescriptors", () => {
  const thinking = {
    id: "thought_level",
    category: "thought_level",
    name: "Thinking",
    currentValue: "medium",
    options: [
      { value: "low", name: "Low" },
      { value: "medium", name: "Medium" },
      { value: "high", name: "High" },
    ],
  };
  const model = { id: "model", category: "model", currentValue: "anthropic/opus", options: [] };

  it("describes reasoning effort for a model that reports a thinking level", () => {
    expect(acpOptionDescriptors([model, thinking])).toEqual([
      {
        id: "reasoningEffort",
        label: "Reasoning",
        type: "select",
        options: [
          { id: "low", label: "Low" },
          { id: "medium", label: "Medium", isDefault: true },
          { id: "high", label: "High" },
        ],
        currentValue: "medium",
      },
    ]);
  });

  it("describes no options for a model that reports no thinking level or context window", () => {
    expect(acpOptionDescriptors([model])).toEqual([]);
    expect(acpOptionDescriptors(undefined)).toEqual([]);
  });

  it("describes the context window only when the model advertises one", () => {
    const context = {
      id: "context",
      category: "context_window",
      currentValue: "default",
      options: [
        { value: "default", name: "Default" },
        { value: "1m", name: "1M" },
      ],
    };
    expect(acpOptionDescriptors([model, context])).toEqual([
      {
        id: "contextWindow",
        label: "Context Window",
        type: "select",
        options: [
          { id: "default", label: "Default", isDefault: true },
          { id: "1m", label: "1M" },
        ],
        currentValue: "default",
      },
    ]);
  });

  it("drops a thinking level that has no usable values", () => {
    const blank = { ...thinking, options: [{ value: " ", name: "Blank" }] };
    expect(acpOptionDescriptors([blank])).toEqual([]);
  });

  it("gives a model without a thinking level none, after switching from one that has it", () => {
    // The first model reports reasoning effort; switching to the second model replaces its options.
    const afterFirst = acpOptionDescriptors([model, thinking]);
    const afterSecond = acpOptionDescriptors([{ ...model, currentValue: "openai/gpt-5" }]);

    expect(afterFirst.map((descriptor) => descriptor.id)).toEqual(["reasoningEffort"]);
    expect(afterSecond).toEqual([]);
  });
});

describe("acpModelSwitchTarget", () => {
  it("sends the provider-prefixed id OpenCode advertised, unchanged", () => {
    // OpenCode's CLI accepts `opencode/big-pickle` (`-m opencode/big-pickle`), so that exact
    // string must reach session/set_config_option. A bare id is not a model OpenCode accepts.
    expect(
      acpModelSwitchTarget({
        requested: "opencode/big-pickle",
        confirmed: undefined,
        configId: "model",
      }),
    ).toBe("opencode/big-pickle");
  });

  it("switches on the first turn when the session still runs OpenCode's default model", () => {
    // The session was created on the default, so the requested model must be applied even
    // though Sparky asked for it at session start.
    expect(
      acpModelSwitchTarget({
        requested: "opencode/big-pickle",
        confirmed: "opencode/default-model",
        configId: "model",
      }),
    ).toBe("opencode/big-pickle");
  });

  it("sends nothing when OpenCode already reports the requested model", () => {
    expect(
      acpModelSwitchTarget({
        requested: "opencode/big-pickle",
        confirmed: "opencode/big-pickle",
        configId: "model",
      }),
    ).toBeUndefined();
  });

  it("sends nothing without a requested model, or without a model option", () => {
    expect(
      acpModelSwitchTarget({ requested: undefined, confirmed: "opencode/a", configId: "model" }),
    ).toBeUndefined();
    expect(
      acpModelSwitchTarget({ requested: "  ", confirmed: "opencode/a", configId: "model" }),
    ).toBeUndefined();
    expect(
      acpModelSwitchTarget({ requested: "opencode/big-pickle", confirmed: undefined, configId: undefined }),
    ).toBeUndefined();
  });
});
