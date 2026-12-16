import type { OrchestrationMessage } from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";

import { prependOlderMessages } from "./useOlderThreadMessages";

function message(id: string): OrchestrationMessage {
  return {
    id,
    role: "user",
    text: id,
    turnId: null,
    streaming: false,
    createdAt: "2026-04-01T00:00:00.000Z",
    updatedAt: "2026-04-01T00:00:00.000Z",
  } as unknown as OrchestrationMessage;
}

describe("prependOlderMessages", () => {
  it("returns the live window unchanged when no older page is loaded", () => {
    const window = [message("m3"), message("m4")];
    expect(prependOlderMessages([], window)).toBe(window);
  });

  it("places older messages before the window, oldest first", () => {
    const merged = prependOlderMessages([message("m1"), message("m2")], [message("m3")]);
    expect(merged.map((entry) => entry.id)).toEqual(["m1", "m2", "m3"]);
  });

  it("reuses the projection across live windows without hiding overlap or changing order", () => {
    const older = Array.from({ length: 900 }, (_, index) => message("older-" + index));
    const live = [message("fresh-a"), message("fresh-b")];
    const first = prependOlderMessages(older, live);
    expect(first).toEqual([...older, ...live]);
    expect(first[899]).toBe(older[899]);
    const nextLive = [live[0]!, { ...live[1]!, text: "new stream text" }];
    expect(prependOlderMessages(older, nextLive).at(-1)).toBe(nextLive[1]);

    const overlaps = [message("older-899"), message("older-400"), message("fresh-c")];
    const merged = prependOlderMessages(older, overlaps);
    expect(merged).toEqual([
      ...older.filter((entry) => entry.id !== "older-899" && entry.id !== "older-400"),
      ...overlaps,
    ]);
    expect(merged.at(-3)).toBe(overlaps[0]);
    expect(prependOlderMessages(older, live)).toEqual(first);
  });

  it("does not accidentally remove duplicate older IDs unless the current window has them", () => {
    const duplicate = message("duplicate");
    const older = [duplicate, duplicate, ...Array.from({ length: 512 }, (_, i) => message("o-" + i))];
    const live = [message("new")];
    const result = prependOlderMessages(older, live);
    expect(result.slice(0, 2)).toEqual([duplicate, duplicate]);
    expect(prependOlderMessages(older, [message("duplicate")])).toHaveLength(513);
  });

  it("skips older messages that the window already contains", () => {
    const merged = prependOlderMessages(
      [message("m2"), message("m3")],
      [message("m3"), message("m4")],
    );
    expect(merged.map((entry) => entry.id)).toEqual(["m2", "m3", "m4"]);
  });
});
