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

// Messages before the turn was requested; the failed turn was requested at REQUESTED_AT.
const BEFORE = "2026-01-01T00:00:00.000Z";
const EARLIER = "2025-12-31T00:00:00.000Z";
const REQUESTED_AT = "2026-01-01T00:00:10.000Z";
const AFTER_REQUEST = "2026-01-01T00:00:20.000Z";

function userMessage(input: {
  turnId?: TurnId | null;
  text: string;
  createdAt?: string;
  attachments?: ReadonlyArray<ChatAttachment>;
  hidden?: boolean;
}) {
  return {
    role: "user" as const,
    turnId: input.turnId ?? null,
    text: input.text,
    createdAt: input.createdAt ?? BEFORE,
    ...(input.attachments ? { attachments: input.attachments } : {}),
    ...(input.hidden !== undefined ? { hidden: input.hidden } : {}),
  };
}

function assistantMessage(turnId: TurnId) {
  return { role: "assistant" as const, turnId, text: "reply", createdAt: AFTER_REQUEST };
}

function failedTurn(turnId: TurnId) {
  return { turnId, state: "error" as const, requestedAt: REQUESTED_AT };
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
          latestTurn: { turnId: TURN_1, state, requestedAt: REQUESTED_AT },
          messages: [userMessage({ turnId: TURN_1, text: "hi" })],
        }),
      ).toBeNull();
    }
  });

  it("returns null when there is no latest turn", () => {
    expect(
      findRetryableTurn({
        latestTurn: null,
        messages: [userMessage({ turnId: TURN_1, text: "hi" })],
      }),
    ).toBeNull();
  });

  it("retries the initiating user message even when the failed turn has an assistant reply", () => {
    // Normal user messages carry no turn id, so the match must work without one.
    const result = findRetryableTurn({
      latestTurn: failedTurn(TURN_1),
      messages: [
        userMessage({ text: "the prompt", createdAt: BEFORE, attachments: [image("a")] }),
        assistantMessage(TURN_1),
      ],
    });
    expect(result).toEqual({
      turnId: TURN_1,
      text: "the prompt",
      attachments: [image("a")],
    });
  });

  it("ignores user messages created after the turn was requested (steering)", () => {
    const result = findRetryableTurn({
      latestTurn: failedTurn(TURN_1),
      messages: [
        userMessage({ text: "original", createdAt: BEFORE }),
        userMessage({ text: "steer", createdAt: AFTER_REQUEST }),
      ],
    });
    expect(result?.text).toBe("original");
  });

  it("prefers a user message tagged with the failed turn", () => {
    const result = findRetryableTurn({
      latestTurn: failedTurn(TURN_2),
      messages: [
        userMessage({ turnId: TURN_1, text: "first", createdAt: EARLIER }),
        userMessage({ turnId: TURN_2, text: "second", createdAt: REQUESTED_AT }),
      ],
    });
    expect(result?.text).toBe("second");
  });

  it("returns null when the initiating message is a hidden Commander message", () => {
    // Retrying the visible prompt from an earlier turn would re-run the wrong request.
    expect(
      findRetryableTurn({
        latestTurn: failedTurn(TURN_2),
        messages: [
          userMessage({ text: "visible earlier", createdAt: EARLIER }),
          userMessage({ text: "hidden inbox", createdAt: BEFORE, hidden: true }),
        ],
      }),
    ).toBeNull();
  });

  it("returns null when a tagged user message for the failed turn is hidden", () => {
    expect(
      findRetryableTurn({
        latestTurn: failedTurn(TURN_2),
        messages: [
          userMessage({ turnId: TURN_1, text: "visible earlier", createdAt: EARLIER }),
          userMessage({ turnId: TURN_2, text: "hidden inbox", hidden: true }),
          assistantMessage(TURN_2),
        ],
      }),
    ).toBeNull();
  });

  it("returns null when no user message precedes the failed turn", () => {
    expect(
      findRetryableTurn({
        latestTurn: failedTurn(TURN_1),
        messages: [assistantMessage(TURN_1)],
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
