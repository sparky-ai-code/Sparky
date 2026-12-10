import { describe, expect, it } from "vite-plus/test";

import {
  forgetQueuedMessages,
  rememberQueuedMessage,
  takeQueuedMessage,
} from "./AgentInbox.ts";

describe("queued message record", () => {
  it("reports a queued message once and then clears it", () => {
    rememberQueuedMessage("agent-a", "commander-a");

    expect(takeQueuedMessage("agent-a", "commander-a")).toBe(true);
    expect(takeQueuedMessage("agent-a", "commander-a")).toBe(false);
  });

  it("matches only the recipient the message was queued for", () => {
    rememberQueuedMessage("agent-b", "commander-b");

    expect(takeQueuedMessage("agent-b", "someone-else")).toBe(false);
    expect(takeQueuedMessage("agent-b", "commander-b")).toBe(true);
  });

  it("forgets everything a thread queued", () => {
    rememberQueuedMessage("agent-c", "commander-c");
    forgetQueuedMessages("agent-c");

    expect(takeQueuedMessage("agent-c", "commander-c")).toBe(false);
  });
});
