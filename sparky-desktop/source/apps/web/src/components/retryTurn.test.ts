import { describe, expect, it } from "vite-plus/test";
import { TurnId, type ChatAttachment } from "@sparky/contracts";
import {
  canRetryLastTurn,
  findRetryableTurn,
  rebuildRetryAttachments,
  type RetryableTurn,
} from "./retryTurn";

const TURN_1 = TurnId.make("turn-1");
const TURN_2 = TurnId.make("turn-2");

function userMessage(input: {
  id: string;
  turnId: TurnId | null;
  text: string;
  attachments?: ReadonlyArray<ChatAttachment>;
  hidden?: boolean;
}) {
  return {
    role: "user" as const,
    turnId: input.turnId,
    text: input.text,
    ...(input.attachments ? { attachments: input.attachments } : {}),
    ...(input.hidden !== undefined ? { hidden: input.hidden } : {}),
  };
}

function image(id: string, name = `${id}.png`): ChatAttachment {
  return { type: "image", id, name, mimeType: "image/png", sizeBytes: 12 };
}

const RETRYABLE: RetryableTurn = { turnId: TURN_1, text: "hello", attachments: [] };

describe("findRetryableTurn", () => {
  it("returns null when the latest turn did not fail", () => {
    for (const state of ["running", "completed", "interrupted"] as const) {
      expect(
        findRetryableTurn({
          latestTurn: { turnId: TURN_1, state },
          messages: [userMessage({ id: "m1", turnId: TURN_1, text: "hi" })],
        }),
      ).toBeNull();
    }
  });

  it("returns null when there is no latest turn", () => {
    expect(
      findRetryableTurn({
        latestTurn: null,
        messages: [userMessage({ id: "m1", turnId: TURN_1, text: "hi" })],
      }),
    ).toBeNull();
  });

  it("prefers the user message tagged with the failed turn over untagged ones", () => {
    const result = findRetryableTurn({
      latestTurn: { turnId: TURN_2, state: "error" },
      messages: [
        userMessage({ id: "m1", turnId: TURN_1, text: "first" }),
        userMessage({ id: "m2", turnId: TURN_2, text: "second", attachments: [image("a")] }),
        userMessage({ id: "m3", turnId: null, text: "untagged trailing" }),
      ],
    });
    expect(result).toEqual({
      turnId: TURN_2,
      text: "second",
      attachments: [image("a")],
    });
  });

  it("falls back to the most recent visible user message when none is tagged", () => {
    const result = findRetryableTurn({
      latestTurn: { turnId: TURN_1, state: "error" },
      messages: [
        userMessage({ id: "m1", turnId: null, text: "older" }),
        userMessage({ id: "m2", turnId: null, text: "newest" }),
      ],
    });
    expect(result?.text).toBe("newest");
    expect(result?.attachments).toEqual([]);
  });

  it("returns null when the failed turn was a hidden Commander turn", () => {
    // Retrying the visible prompt from an earlier turn would re-run the wrong request.
    expect(
      findRetryableTurn({
        latestTurn: { turnId: TURN_2, state: "error" },
        messages: [
          userMessage({ id: "m1", turnId: TURN_1, text: "visible earlier" }),
          userMessage({ id: "m2", turnId: TURN_2, text: "hidden inbox", hidden: true }),
          { role: "assistant" as const, turnId: TURN_2, text: "failed" },
        ],
      }),
    ).toBeNull();
  });

  it("ignores hidden untagged user messages when falling back", () => {
    const result = findRetryableTurn({
      latestTurn: { turnId: TURN_1, state: "error" },
      messages: [
        userMessage({ id: "m1", turnId: null, text: "visible" }),
        userMessage({ id: "m2", turnId: null, text: "hidden inbox", hidden: true }),
      ],
    });
    expect(result?.text).toBe("visible");
  });

  it("returns null when the failed turn has no user message", () => {
    expect(
      findRetryableTurn({
        latestTurn: { turnId: TURN_1, state: "error" },
        messages: [{ role: "assistant" as const, turnId: TURN_1, text: "x" }],
      }),
    ).toBeNull();
  });
});

describe("canRetryLastTurn", () => {
  const idle = {
    retryableTurn: RETRYABLE,
    sessionStatus: "ready" as const,
    isWorking: false,
    hasPendingApproval: false,
    hasPendingUserInput: false,
  };

  it("allows retry for an idle thread with a failed turn", () => {
    expect(canRetryLastTurn(idle)).toBe(true);
    expect(canRetryLastTurn({ ...idle, sessionStatus: null })).toBe(true);
    expect(canRetryLastTurn({ ...idle, sessionStatus: "error" })).toBe(true);
  });

  it("blocks retry when there is nothing to retry", () => {
    expect(canRetryLastTurn({ ...idle, retryableTurn: null })).toBe(false);
  });

  it("blocks retry while the thread is running or starting", () => {
    expect(canRetryLastTurn({ ...idle, sessionStatus: "running" })).toBe(false);
    expect(canRetryLastTurn({ ...idle, sessionStatus: "starting" })).toBe(false);
    expect(canRetryLastTurn({ ...idle, isWorking: true })).toBe(false);
  });

  it("blocks retry while an approval or user input is pending", () => {
    expect(canRetryLastTurn({ ...idle, hasPendingApproval: true })).toBe(false);
    expect(canRetryLastTurn({ ...idle, hasPendingUserInput: true })).toBe(false);
  });

});

describe("rebuildRetryAttachments", () => {
  it("re-reads every image that still resolves", async () => {
    const result = await rebuildRetryAttachments({
      attachments: [image("a"), image("b")],
      resolveUrl: (id) => `https://server/${id}`,
      readDataUrl: async (url) => `data:image/png;base64,${url.slice(-1)}`,
    });
    expect(result.droppedCount).toBe(0);
    expect(result.uploads).toEqual([
      {
        type: "image",
        name: "a.png",
        mimeType: "image/png",
        sizeBytes: 12,
        dataUrl: "data:image/png;base64,a",
      },
      {
        type: "image",
        name: "b.png",
        mimeType: "image/png",
        sizeBytes: 12,
        dataUrl: "data:image/png;base64,b",
      },
    ]);
  });

  it("drops images with no URL or a failed read and counts them", async () => {
    const result = await rebuildRetryAttachments({
      attachments: [image("missing"), image("broken"), image("ok")],
      resolveUrl: (id) => (id === "missing" ? undefined : `https://server/${id}`),
      readDataUrl: async (url) => {
        if (url.endsWith("broken")) throw new Error("404");
        return "data:image/png;base64,AA";
      },
    });
    expect(result.droppedCount).toBe(2);
    expect(result.uploads.map((upload) => upload.name)).toEqual(["ok.png"]);
  });

  it("returns no uploads for a message without images", async () => {
    const result = await rebuildRetryAttachments({
      attachments: [],
      resolveUrl: () => undefined,
      readDataUrl: async () => "unused",
    });
    expect(result).toEqual({ uploads: [], droppedCount: 0 });
  });
});
