import { describe, expect, it } from "vite-plus/test";
import { makeCommanderReplyCapture } from "./commanderReplyCapture.ts";

describe("makeCommanderReplyCapture", () => {
  it("resolves with the text streamed for the finished message when the completion carries none", async () => {
    const capture = makeCommanderReplyCapture();
    const reply = capture.expect("req");
    capture.turnStarted("c1", "req");
    capture.observeAssistant("c1", "m1", "Hel", true);
    capture.observeAssistant("c1", "m1", "lo", true);
    capture.observeAssistant("c1", "m1", "", false);
    capture.replyFinished("c1", "m1", "", false);
    await expect(reply).resolves.toBe("Hello");
  });

  it("ignores a finish for a message that already existed when the request was armed", async () => {
    const capture = makeCommanderReplyCapture();
    capture.observeAssistant("c1", "earlier", "older turn", true);
    const reply = capture.expect("req");
    capture.turnStarted("c1", "req");
    // The earlier turn finishes after the request was armed. It must not settle the request.
    capture.replyFinished("c1", "earlier", "", false);
    capture.observeAssistant("c1", "m2", "summary", true);
    capture.replyFinished("c1", "m2", "", false);
    await expect(reply).resolves.toBe("summary");
  });

  it("rejects when the request's own turn ends in a session error", async () => {
    const capture = makeCommanderReplyCapture();
    const reply = capture.expect("req");
    capture.turnStarted("c1", "req");
    capture.replyFinished("c1", null, "provider failed", true);
    await expect(reply).rejects.toThrow("provider failed");
  });

  it("does nothing for a finish when no request is armed", async () => {
    const capture = makeCommanderReplyCapture();
    capture.replyFinished("c1", "m1", "text", false);
    const reply = capture.expect("req");
    capture.turnStarted("c1", "req");
    capture.observeAssistant("c1", "m2", "later", true);
    capture.replyFinished("c1", "m2", "", false);
    await expect(reply).resolves.toBe("later");
  });
});
