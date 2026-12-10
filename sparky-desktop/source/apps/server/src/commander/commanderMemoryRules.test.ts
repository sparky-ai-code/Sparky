import { describe, expect, it } from "vite-plus/test";

import { normalizeMemoryDocument } from "./commanderStore.ts";

const OLD_DONE_RULE =
  "\"Done\" isn't enough most of the time. Often what the user asked for isn't achieved, so don't tell the user anything about a thread that failed to accomplish something.";
const NEW_STATUS_RULE = "- Status is automatic.";

describe("normalizeMemoryDocument operating rules", () => {
  it("gives a new memory file the current rules", () => {
    const text = normalizeMemoryDocument("");
    expect(text).toContain(NEW_STATUS_RULE);
    expect(text).not.toContain(OLD_DONE_RULE);
  });

  it("replaces the rules an existing file was written with, without keeping old lines", () => {
    const existing = [
      "# Sparky Commander memory",
      "",
      "Operating rules. Follow these without waiting to be asked:",
      "- Report to the user with a short summary. Keep agent-to-agent messages out of the user's chat.",
      "",
      `${OLD_DONE_RULE} Only do that when the user specifically asked you to. If they didn't, keep messaging the thread until you see the result is good enough.`,
      "",
      "## Liked",
      "- short answers",
      "",
    ].join("\n");

    const text = normalizeMemoryDocument(existing);
    expect(text).toContain(NEW_STATUS_RULE);
    expect(text).not.toContain(OLD_DONE_RULE);
    expect(text).toContain("- short answers");
    expect(text.match(/Operating rules\./g)).toHaveLength(1);
  });

  it("removes an obsolete rule that follows custom text, and keeps the custom text", () => {
    const existing = [
      "# Sparky Commander memory",
      "",
      "Operating rules. Follow these without waiting to be asked:",
      "- Report to the user with a short summary. Keep agent-to-agent messages out of the user's chat.",
      "",
      "Keep replies concise.",
      "",
      `${OLD_DONE_RULE} Only do that when the user specifically asked you to. If they didn't, keep messaging the thread until you see the result is good enough.`,
      "",
      "## Liked",
      "- short answers",
      "",
    ].join("\n");

    const text = normalizeMemoryDocument(existing);
    expect(text).not.toContain(OLD_DONE_RULE);
    expect(text).toContain("Keep replies concise.");
    expect(text).toContain(NEW_STATUS_RULE);
    expect(text.match(/Operating rules\./g)).toHaveLength(1);
  });
});
