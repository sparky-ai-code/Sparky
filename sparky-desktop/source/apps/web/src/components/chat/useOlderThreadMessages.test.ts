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

  it("skips older messages that the window already contains", () => {
    const merged = prependOlderMessages(
      [message("m2"), message("m3")],
      [message("m3"), message("m4")],
    );
    expect(merged.map((entry) => entry.id)).toEqual(["m2", "m3", "m4"]);
  });
});
