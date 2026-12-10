import type {
  EnvironmentId,
  MessageId,
  ModelSelection,
  ThreadId,
  TurnId,
} from "@sparky/contracts";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import {
  type QueuedTurnEntry,
  type QueuedTurnShellSnapshot,
  resolveQueuedTurnReadiness,
  restoreQueuedTurnEntries,
  useQueuedTurnStore,
} from "./queuedTurnStore";

const TURN_ID = "turn-1" as TurnId;

function shell(overrides: Partial<QueuedTurnShellSnapshot> = {}): QueuedTurnShellSnapshot {
  return {
    latestTurn: null,
    session: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    ...overrides,
  } as QueuedTurnShellSnapshot;
}

function latestTurn(state: "running" | "completed" | "error" | "interrupted") {
  return {
    turnId: TURN_ID,
    state,
    requestedAt: "2026-01-01T00:00:00.000Z",
    startedAt: "2026-01-01T00:00:00.000Z",
    completedAt: state === "running" ? null : "2026-01-01T00:00:01.000Z",
    assistantMessageId: null,
  };
}

function entry(threadKey: string, overrides: Partial<QueuedTurnEntry> = {}): QueuedTurnEntry {
  return {
    threadKey,
    environmentId: "env-1" as EnvironmentId,
    threadId: "thread-1" as ThreadId,
    queuedAt: "2026-01-01T00:00:00.000Z",
    status: "queued",
    userReleased: false,
    failureMessage: null,
    payload: {
      messageId: "message-1" as MessageId,
      text: "next step",
      title: "next step",
      modelSelection: { instanceId: "default", model: "model-a" } as ModelSelection,
      runtimeMode: "full-access",
      interactionMode: "default",
      workspaceContext: "project",
      attachments: [],
    } as QueuedTurnEntry["payload"],
    draft: {
      prompt: "next step",
      images: [],
      terminalContexts: [],
      elementContexts: [],
      previewAnnotations: [],
      reviewComments: [],
    },
    ...overrides,
  };
}

describe("resolveQueuedTurnReadiness", () => {
  it("is busy while a turn is active", () => {
    expect(
      resolveQueuedTurnReadiness(
        shell({
          latestTurn: latestTurn("running") as never,
          session: { activeTurnId: TURN_ID } as never,
        }),
      ),
    ).toBe("busy");
  });

  it("is busy while an approval or user input is pending", () => {
    expect(
      resolveQueuedTurnReadiness(
        shell({ latestTurn: latestTurn("completed") as never, hasPendingApprovals: true }),
      ),
    ).toBe("busy");
    expect(
      resolveQueuedTurnReadiness(
        shell({ latestTurn: latestTurn("completed") as never, hasPendingUserInput: true }),
      ),
    ).toBe("busy");
  });

  it("is settled once the latest turn completed", () => {
    expect(
      resolveQueuedTurnReadiness(shell({ latestTurn: latestTurn("completed") as never })),
    ).toBe("settled");
  });

  it("is settled for a thread with no turns yet", () => {
    expect(resolveQueuedTurnReadiness(shell())).toBe("settled");
  });

  it("is failed when the session was interrupted even without a latest turn", () => {
    expect(
      resolveQueuedTurnReadiness(
        shell({ session: { status: "interrupted", activeTurnId: null } as never }),
      ),
    ).toBe("failed");
  });

  it("is failed when the latest turn errored or was interrupted", () => {
    expect(resolveQueuedTurnReadiness(shell({ latestTurn: latestTurn("error") as never }))).toBe(
      "failed",
    );
    expect(
      resolveQueuedTurnReadiness(shell({ latestTurn: latestTurn("interrupted") as never })),
    ).toBe("failed");
  });
});

describe("useQueuedTurnStore", () => {
  beforeEach(() => {
    useQueuedTurnStore.setState({ entriesByThreadKey: {} });
  });

  it("keeps one entry per thread and replaces it on enqueue", () => {
    const { enqueue } = useQueuedTurnStore.getState();
    enqueue(entry("env-1:thread-1"));
    enqueue(entry("env-1:thread-1", { queuedAt: "2026-01-01T00:00:05.000Z" }));
    const entries = useQueuedTurnStore.getState().entriesByThreadKey;
    expect(Object.keys(entries)).toEqual(["env-1:thread-1"]);
    expect(entries["env-1:thread-1"]?.queuedAt).toBe("2026-01-01T00:00:05.000Z");
  });

  it("holds a failed message and releases it for sending", () => {
    const store = useQueuedTurnStore.getState();
    store.enqueue(entry("k"));
    store.update("k", { status: "held", failureMessage: "Not sent: the turn failed." });
    expect(useQueuedTurnStore.getState().entriesByThreadKey.k?.status).toBe("held");

    useQueuedTurnStore.getState().release("k");
    const released = useQueuedTurnStore.getState().entriesByThreadKey.k;
    expect(released?.status).toBe("queued");
    expect(released?.userReleased).toBe(true);
    expect(released?.failureMessage).toBeNull();
  });

  it("removes an entry and ignores updates to a missing one", () => {
    const store = useQueuedTurnStore.getState();
    store.enqueue(entry("k"));
    store.remove("k");
    store.update("k", { status: "held" });
    store.release("k");
    expect(useQueuedTurnStore.getState().entriesByThreadKey).toEqual({});
  });
});

describe("restoreQueuedTurnEntries", () => {
  it("holds a message that was mid-dispatch when the app closed", () => {
    const restored = restoreQueuedTurnEntries({
      entriesByThreadKey: {
        k: entry("k", { status: "dispatching", userReleased: true }),
      },
    });
    expect(restored.k?.status).toBe("held");
    expect(restored.k?.userReleased).toBe(false);
    expect(restored.k?.failureMessage).toContain("Not sent");
  });

  it("holds a message caught mid-edit by a reload", () => {
    const restored = restoreQueuedTurnEntries({
      entriesByThreadKey: { k: entry("k", { status: "editing" }) },
    });
    expect(restored.k?.status).toBe("held");
    expect(restored.k?.failureMessage).toContain("Still queued");
  });

  it("keeps waiting messages queued but clears the release flag", () => {
    const restored = restoreQueuedTurnEntries({
      entriesByThreadKey: { k: entry("k", { userReleased: true }) },
    });
    expect(restored.k?.status).toBe("queued");
    expect(restored.k?.userReleased).toBe(false);
  });

  it("drops malformed values and tolerates an empty store", () => {
    expect(restoreQueuedTurnEntries(undefined)).toEqual({});
    expect(restoreQueuedTurnEntries({ entriesByThreadKey: { k: "junk" } })).toEqual({});
  });
});
