import { describe, expect, it } from "vite-plus/test";
import { makeCommanderReplyCapture } from "./commanderReplyCapture.ts";

describe("makeCommanderReplyCapture", () => {
  it("resolves with the text streamed for the finished message when the completion carries none", async () => {
    const capture = makeCommanderReplyCapture();
    const reply = capture.expect("req");
    capture.turnStarted("c1", "req");
    capture.turnSignal("c1", { kind: "running" });
    capture.observeAssistant("c1", "m1", "Hel", true);
    capture.observeAssistant("c1", "m1", "lo", true);
    capture.observeAssistant("c1", "m1", "", false);
    capture.turnSignal("c1", { kind: "ended" });
    await expect(reply).resolves.toBe("Hello");
  });

  it("does not settle on a completed preamble before a tool call", async () => {
    const capture = makeCommanderReplyCapture();
    const reply = capture.expect("req");
    capture.turnStarted("c1", "req");
    capture.turnSignal("c1", { kind: "running" });
    capture.observeAssistant("c1", "m1", "Let me inspect the agents.", false);
    let settled = false;
    reply.then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);

    capture.observeAssistant("c1", "m2", "Summary of the agents.", false);
    capture.turnSignal("c1", { kind: "ended" });
    await expect(reply).resolves.toBe("Summary of the agents.");
  });

  it("keeps the last non-empty reply when the final message is empty", async () => {
    const capture = makeCommanderReplyCapture();
    const reply = capture.expect("req");
    capture.turnStarted("c1", "req");
    capture.turnSignal("c1", { kind: "running" });
    capture.observeAssistant("c1", "m1", "summary", false);
    capture.observeAssistant("c1", "m2", "", false);
    capture.turnSignal("c1", { kind: "ended" });
    await expect(reply).resolves.toBe("summary");
  });

  it("ignores an end for an earlier turn that had not run since arming", async () => {
    const capture = makeCommanderReplyCapture();
    capture.observeAssistant("c1", "earlier", "older turn", true);
    const reply = capture.expect("req");
    capture.turnStarted("c1", "req");
    // The earlier turn ends after the request was armed. It must not settle the request.
    capture.turnSignal("c1", { kind: "ended" });
    capture.turnSignal("c1", { kind: "running" });
    capture.observeAssistant("c1", "m2", "summary", false);
    capture.turnSignal("c1", { kind: "ended" });
    await expect(reply).resolves.toBe("summary");
  });

  it("excludes a message that existed before arming from the reply", async () => {
    const capture = makeCommanderReplyCapture();
    capture.observeAssistant("c1", "earlier", "older turn", true);
    const reply = capture.expect("req");
    capture.turnStarted("c1", "req");
    capture.turnSignal("c1", { kind: "running" });
    capture.observeAssistant("c1", "earlier", "", false);
    capture.turnSignal("c1", { kind: "ended" });
    await expect(reply).resolves.toBe("");
  });

  it("rejects when the request's own turn ends in a session error", async () => {
    const capture = makeCommanderReplyCapture();
    const reply = capture.expect("req");
    capture.turnStarted("c1", "req");
    capture.turnSignal("c1", { kind: "running" });
    capture.turnSignal("c1", { kind: "errored", reason: "provider failed" });
    await expect(reply).rejects.toThrow("provider failed");
  });

  it("does nothing for a signal when no request is armed", async () => {
    const capture = makeCommanderReplyCapture();
    capture.turnSignal("c1", { kind: "ended" });
    const reply = capture.expect("req");
    capture.turnStarted("c1", "req");
    capture.turnSignal("c1", { kind: "running" });
    capture.observeAssistant("c1", "m2", "later", true);
    capture.observeAssistant("c1", "m2", "", false);
    capture.turnSignal("c1", { kind: "ended" });
    await expect(reply).resolves.toBe("later");
  });
});
