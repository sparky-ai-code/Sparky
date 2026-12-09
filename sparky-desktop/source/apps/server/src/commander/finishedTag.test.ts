import type { OrchestrationEvent } from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";

import { finishedTagText, makeFinishedTagReporter, type FinishedTagPorts } from "./finishedTag.ts";

const COMMANDER = "commander-1";
const AGENT = "agent-1";

function sessionEvent(
  threadId: string,
  status: string,
  activeTurnId: string | null,
): OrchestrationEvent {
  return {
    type: "thread.session-set",
    payload: { threadId, session: { threadId, status, activeTurnId } },
  } as unknown as OrchestrationEvent;
}

function harness(owners: Record<string, string> = { [AGENT]: COMMANDER }) {
  const enqueued: Array<{ commanderId: string; threadId: string; text: string }> = [];
  const queued = new Set<string>();
  const forgotten: string[] = [];
  const errors: unknown[] = [];
  const ports: FinishedTagPorts = {
    ownerOf: async (threadId) => owners[threadId] ?? null,
    enqueue: async (input) => {
      enqueued.push(input);
    },
    takeQueuedMessage: (threadId, commanderId) => queued.delete(`${threadId}->${commanderId}`),
    forgetQueuedMessages: (threadId) => {
      forgotten.push(threadId);
    },
    onError: (cause) => {
      errors.push(cause);
    },
  };
  return { reporter: makeFinishedTagReporter(ports), enqueued, queued, forgotten, errors };
}

describe("finishedTagText", () => {
  it("names the thread and says it finished", () => {
    expect(finishedTagText(AGENT)).toBe("Thread agent-1 finished");
  });
});

describe("makeFinishedTagReporter", () => {
  it("posts one finished tag when a background thread ends its turn", async () => {
    const { reporter, enqueued } = harness();

    await reporter.handleOrchestrationEvent(sessionEvent(AGENT, "running", "turn-1"));
    await reporter.handleOrchestrationEvent(sessionEvent(AGENT, "ready", null));

    expect(enqueued).toEqual([
      { commanderId: COMMANDER, threadId: AGENT, text: "Thread agent-1 finished" },
    ]);
  });

  it("does not tag a thread that no Commander owns", async () => {
    const { reporter, enqueued } = harness({});

    await reporter.handleOrchestrationEvent(sessionEvent("user-thread", "running", "turn-1"));
    await reporter.handleOrchestrationEvent(sessionEvent("user-thread", "ready", null));

    expect(enqueued).toEqual([]);
  });

  it("skips the tag when the agent already messaged the Commander during the turn", async () => {
    const { reporter, enqueued, queued } = harness();
    queued.add(`${AGENT}->${COMMANDER}`);

    await reporter.handleOrchestrationEvent(sessionEvent(AGENT, "running", "turn-1"));
    await reporter.handleOrchestrationEvent(sessionEvent(AGENT, "ready", null));

    expect(enqueued).toEqual([]);
    expect(queued.size).toBe(0);
  });

  it("clears queued messages once when a turn starts, not on repeated updates", async () => {
    const { reporter, forgotten } = harness();

    await reporter.handleOrchestrationEvent(sessionEvent(AGENT, "running", "turn-1"));
    await reporter.handleOrchestrationEvent(sessionEvent(AGENT, "running", "turn-1"));

    expect(forgotten).toEqual([AGENT]);
  });

  it("tags each turn once across two turns", async () => {
    const { reporter, enqueued } = harness();

    await reporter.handleOrchestrationEvent(sessionEvent(AGENT, "running", "turn-1"));
    await reporter.handleOrchestrationEvent(sessionEvent(AGENT, "ready", null));
    await reporter.handleOrchestrationEvent(sessionEvent(AGENT, "running", "turn-2"));
    await reporter.handleOrchestrationEvent(sessionEvent(AGENT, "ready", null));
    await reporter.handleOrchestrationEvent(sessionEvent(AGENT, "ready", null));

    expect(enqueued).toHaveLength(2);
  });

  it("does not close the turn on a running update with no active turn", async () => {
    const { reporter, enqueued } = harness();

    await reporter.handleOrchestrationEvent(sessionEvent(AGENT, "running", "turn-1"));
    await reporter.handleOrchestrationEvent(sessionEvent(AGENT, "running", null));
    expect(enqueued).toEqual([]);

    await reporter.handleOrchestrationEvent(sessionEvent(AGENT, "ready", null));
    expect(enqueued).toHaveLength(1);
  });

  it("tags a turn that ends in an error", async () => {
    const { reporter, enqueued } = harness();

    await reporter.handleOrchestrationEvent(sessionEvent(AGENT, "running", "turn-1"));
    await reporter.handleOrchestrationEvent(sessionEvent(AGENT, "error", null));

    expect(enqueued).toHaveLength(1);
  });

  it("ignores events that are not session updates", async () => {
    const { reporter, enqueued } = harness();

    await reporter.handleOrchestrationEvent({
      type: "thread.message-sent",
      payload: { threadId: AGENT },
    } as unknown as OrchestrationEvent);

    expect(enqueued).toEqual([]);
  });

  it("reports a failed lookup to onError instead of throwing", async () => {
    const failure = new Error("store unavailable");
    const errors: unknown[] = [];
    const reporter = makeFinishedTagReporter({
      ownerOf: async () => {
        throw failure;
      },
      enqueue: async () => undefined,
      takeQueuedMessage: () => false,
      forgetQueuedMessages: () => undefined,
      onError: (cause) => {
        errors.push(cause);
      },
    });

    await expect(
      reporter.handleOrchestrationEvent(sessionEvent(AGENT, "running", "turn-1")),
    ).resolves.toBeUndefined();
    expect(errors).toEqual([failure]);
  });
});
