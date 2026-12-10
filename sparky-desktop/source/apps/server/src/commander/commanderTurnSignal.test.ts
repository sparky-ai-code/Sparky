import { describe, expect, it } from "vite-plus/test";

import type { OrchestrationEvent } from "@sparky/contracts";

import { turnSignalFromOrchestration } from "./commanderTurnSignal.ts";

function session(status: string, activeTurnId: string | null, lastError: string | null = null) {
  return {
    type: "thread.session-set",
    payload: { threadId: "t1", session: { threadId: "t1", status, activeTurnId, lastError } },
  } as unknown as OrchestrationEvent;
}

describe("turnSignalFromOrchestration", () => {
  it("reports running for a session with an active running turn", () => {
    expect(turnSignalFromOrchestration(session("running", "turn-1"))).toEqual({
      threadId: "t1",
      signal: { kind: "running" },
    });
  });

  it("reports ended when the session is ready with no active turn", () => {
    expect(turnSignalFromOrchestration(session("ready", null))?.signal).toEqual({ kind: "ended" });
  });

  it("reports an interrupted turn as errored, not as a successful end", () => {
    expect(turnSignalFromOrchestration(session("interrupted", null))?.signal).toEqual({
      kind: "errored",
      reason: "The turn was interrupted before it replied.",
    });
  });

  it("does not report ended while the session is starting or still has a turn", () => {
    expect(turnSignalFromOrchestration(session("starting", null))).toBeNull();
    expect(turnSignalFromOrchestration(session("running", null))).toBeNull();
    expect(turnSignalFromOrchestration(session("ready", "turn-1"))).toBeNull();
  });

  it("reports errored with the session error, or a fallback message", () => {
    expect(turnSignalFromOrchestration(session("error", null, "provider failed"))?.signal).toEqual({
      kind: "errored",
      reason: "provider failed",
    });
    expect(turnSignalFromOrchestration(session("error", null))?.signal).toEqual({
      kind: "errored",
      reason: "The thread ended with an error.",
    });
    expect(turnSignalFromOrchestration(session("stopped", null))?.signal).toEqual({
      kind: "errored",
      reason: "The thread stopped before it replied.",
    });
  });

  it("ignores events that are not session updates", () => {
    const message = {
      type: "thread.message-sent",
      payload: { threadId: "t1", messageId: "m1", role: "assistant", text: "done", streaming: false, turnId: null },
    } as unknown as OrchestrationEvent;
    expect(turnSignalFromOrchestration(message)).toBeNull();
  });
});
