import { describe, expect, it } from "vite-plus/test";

import {
  ACK_LINES,
  buildGroupTaskPrompt,
  cleanGroupReply,
  GROUP_FAILURE_LINE,
  isRelevantToCommander,
  MAX_GROUP_REPLY_CHARS,
  mentionsName,
  pickAckLine,
} from "./commanderGroupRelevance.ts";

const deployer = { name: "Deploy Bot", title: "Deploy the staging server" };

describe("isRelevantToCommander", () => {
  it("answers when the message names the Commander", () => {
    expect(isRelevantToCommander("hey deploy bot, status?", deployer)).toBe(true);
  });

  it("answers when the message shares two words with its work", () => {
    expect(isRelevantToCommander("can you deploy the staging build", deployer)).toBe(true);
  });

  it("stays silent for one shared word when the focus has several words", () => {
    expect(isRelevantToCommander("the staging tests look odd", deployer)).toBe(false);
  });

  it("stays silent for small talk", () => {
    expect(isRelevantToCommander("thanks, sounds good", deployer)).toBe(false);
    expect(isRelevantToCommander("ok", deployer)).toBe(false);
  });

  it("stays silent for an unrelated request", () => {
    expect(isRelevantToCommander("write a poem about the sea", deployer)).toBe(false);
  });

  it("needs only one shared word when the focus has one word", () => {
    const releaser = { name: "", title: "Release" };
    expect(isRelevantToCommander("cut the release today", releaser)).toBe(true);
    expect(isRelevantToCommander("cut the build today", releaser)).toBe(false);
  });

  it("is case-insensitive", () => {
    expect(isRelevantToCommander("DEPLOY THE STAGING SERVER", deployer)).toBe(true);
  });

  it("stays silent when the focus has no meaningful words", () => {
    expect(isRelevantToCommander("deploy the staging server", { name: "", title: "the a" })).toBe(false);
  });
});

describe("mentionsName", () => {
  it("matches a whole name only", () => {
    expect(mentionsName("ping ops now", "Ops")).toBe(true);
    expect(mentionsName("loops are fine", "Ops")).toBe(false);
  });

  it("escapes regex characters in names", () => {
    expect(mentionsName("run c++ builds", "c++")).toBe(true);
    expect(mentionsName("run cxx builds", "c++")).toBe(false);
  });

  it("never matches an empty name", () => {
    expect(mentionsName("anything", "   ")).toBe(false);
  });
});

describe("pickAckLine", () => {
  it("picks from the casual lines and never names an agent", () => {
    for (const seed of ["a", "msg-1", "msg-2", "x".repeat(50)]) {
      const line = pickAckLine(seed);
      expect(ACK_LINES).toContain(line);
      expect(line).not.toMatch(/agent|respond as/i);
    }
  });

  it("is stable for the same seed", () => {
    expect(pickAckLine("same-message")).toBe(pickAckLine("same-message"));
  });
});

describe("buildGroupTaskPrompt", () => {
  it("quotes the user's message and asks for a short result", () => {
    const prompt = buildGroupTaskPrompt("deploy the staging build");
    expect(prompt).toContain('"""deploy the staging build"""');
    expect(prompt).toContain("one or two short");
    expect(prompt).toContain("Do not describe your tool use");
  });
});

describe("cleanGroupReply", () => {
  it("trims whitespace", () => {
    expect(cleanGroupReply("  done  \n")).toBe("done");
  });

  it("cuts a long reply to the limit with an ellipsis", () => {
    const cut = cleanGroupReply("a".repeat(MAX_GROUP_REPLY_CHARS + 50));
    expect(cut.length).toBe(MAX_GROUP_REPLY_CHARS + 3);
    expect(cut.endsWith("...")).toBe(true);
  });

  it("keeps the failure line free of internal detail", () => {
    expect(GROUP_FAILURE_LINE).toBe("I couldn't finish that one.");
  });
});
