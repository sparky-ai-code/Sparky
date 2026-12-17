import { describe, expect, it } from "vite-plus/test";
import { ProviderInstanceId } from "@sparky/contracts";

import {
  providerModelKey,
  sortModelsForProviderInstance,
  sortProviderModelItems,
} from "./modelOrdering";

const CODEX_WORK_ID = ProviderInstanceId.make("codex_work");
const CLAUDE_ID = ProviderInstanceId.make("claudeAgent");

describe("model ordering", () => {
  it("groups favorites first while preserving provider model order inside each group", () => {
    const models = [
      { slug: "gpt-5.5" },
      { slug: "gpt-5.4-mini" },
      { slug: "crest-alpha" },
      { slug: "gpt-5.3-codex" },
    ];

    expect(
      sortModelsForProviderInstance(models, {
        favoriteModels: ["gpt-5.5", "gpt-5.4-mini", "crest-alpha"],
        groupFavorites: true,
        modelOrder: ["gpt-5.4-mini", "gpt-5.5", "crest-alpha", "gpt-5.3-codex"],
      }).map((model) => model.slug),
    ).toEqual(["gpt-5.4-mini", "gpt-5.5", "crest-alpha", "gpt-5.3-codex"]);
  });

  it("sorts the favorites view by provider order, then provider model order", () => {
    const items = [
      { instanceId: CODEX_WORK_ID, slug: "gpt-5.4-mini" },
      { instanceId: CODEX_WORK_ID, slug: "gpt-5.5" },
      { instanceId: CODEX_WORK_ID, slug: "crest-alpha" },
      { instanceId: CLAUDE_ID, slug: "claude-opus-4-6" },
    ];
    const favoriteKeys = [
      providerModelKey(CODEX_WORK_ID, "gpt-5.5"),
      providerModelKey(CLAUDE_ID, "claude-opus-4-6"),
      providerModelKey(CODEX_WORK_ID, "gpt-5.4-mini"),
      providerModelKey(CODEX_WORK_ID, "crest-alpha"),
    ];

    expect(
      sortProviderModelItems(items, {
        favoriteModelKeys: favoriteKeys,
        instanceOrder: [CODEX_WORK_ID, CLAUDE_ID],
      }).map((item) => item.slug),
    ).toEqual(["gpt-5.4-mini", "gpt-5.5", "crest-alpha", "claude-opus-4-6"]);
  });
  it("returns a copy for an unprioritized unique catalog", () => {
    const items = [
      { instanceId: CLAUDE_ID, slug: "haiku" },
      { instanceId: CODEX_WORK_ID, slug: "gpt" },
    ];
    const result = sortProviderModelItems(items, {
      groupFavorites: true,
      favoriteModelKeys: ["somewhere:else"],
    });
    expect(result).not.toBe(items);
    expect(result[0]).toBe(items[0]);
    expect(result[1]).toBe(items[1]);
  });

  it("uses the last position of duplicate model keys while retaining tie order", () => {
    const items = [
      { instanceId: CODEX_WORK_ID, slug: "repeat", serial: 1 },
      { instanceId: CLAUDE_ID, slug: "other", serial: 2 },
      { instanceId: CODEX_WORK_ID, slug: "repeat", serial: 3 },
    ];
    expect(sortProviderModelItems(items).map((row) => row.serial)).toEqual([2, 1, 3]);
    expect(
      sortProviderModelItems(items, {
        groupFavorites: true,
        favoriteModelKeys: new Set([providerModelKey(CODEX_WORK_ID, "repeat")]),
        instanceOrder: [CLAUDE_ID, CODEX_WORK_ID],
      }).map((row) => row.serial),
    ).toEqual([1, 3, 2]);
  });
});
