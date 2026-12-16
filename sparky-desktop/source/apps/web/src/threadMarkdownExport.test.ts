import { describe, expect, it } from "vite-plus/test";
import { TurnId } from "@sparky/contracts";

import { buildThreadMarkdown, threadMarkdownFileName } from "./threadMarkdownExport";

const base = {
  title: "Fix login bug",
  model: "gpt-5",
  branch: "feature/login",
  messages: [],
  activities: [],
  proposedPlans: [],
};

describe("buildThreadMarkdown", () => {
  it("writes the header and an empty transcript", () => {
    expect(buildThreadMarkdown(base)).toBe(
      ["# Fix login bug", "", "- **Model:** gpt-5", "- **Branch:** feature/login", ""].join("\n"),
    );
  });

  it("leaves out hidden turns and their tool activity", () => {
    const markdown = buildThreadMarkdown({
      ...base,
      messages: [
        { role: "user", text: "Visible question", turnId: TurnId.make("t1") },
        { role: "user", text: "Commander prompt", turnId: TurnId.make("t2"), hidden: true },
        { role: "assistant", text: "Commander reply", turnId: TurnId.make("t2"), hidden: true },
        { role: "assistant", text: "Visible answer", turnId: TurnId.make("t1") },
      ],
      activities: [
        { tone: "tool", summary: "Hidden tool", turnId: TurnId.make("t2") },
        { tone: "error", summary: "Visible error", turnId: null },
      ],
    });
    expect(markdown).toContain("Visible question");
    expect(markdown).toContain("Visible answer");
    expect(markdown).toContain("Visible error");
    expect(markdown).not.toContain("Commander");
    expect(markdown).not.toContain("Hidden tool");
  });

  it("falls back to unknown model and no branch", () => {
    const markdown = buildThreadMarkdown({ ...base, model: null, branch: null });
    expect(markdown).toContain("- **Model:** unknown");
    expect(markdown).toContain("- **Branch:** none");
  });

  it("renders user and assistant turns in order", () => {
    const markdown = buildThreadMarkdown({
      ...base,
      messages: [
        { role: "user", text: "Why does login fail?", turnId: TurnId.make("t1") },
        { role: "assistant", text: "The token is expired.", turnId: TurnId.make("t1") },
        { role: "user", text: "Fix it.", turnId: TurnId.make("t2") },
        { role: "assistant", text: "Done.", turnId: TurnId.make("t2") },
      ],
    });
    const you = markdown.indexOf("## You\n\nWhy does login fail?");
    const reply = markdown.indexOf("## Assistant\n\nThe token is expired.");
    const second = markdown.indexOf("## You\n\nFix it.");
    expect(you).toBeGreaterThan(0);
    expect(reply).toBeGreaterThan(you);
    expect(second).toBeGreaterThan(reply);
    expect(markdown.endsWith("## Assistant\n\nDone.\n")).toBe(true);
  });

  it("drops system messages and empty placeholders", () => {
    const markdown = buildThreadMarkdown({
      ...base,
      messages: [
        { role: "system", text: "internal", turnId: null },
        { role: "assistant", text: "   ", turnId: TurnId.make("t1") },
        { role: "user", text: "Hello", turnId: TurnId.make("t1") },
      ],
    });
    expect(markdown).not.toContain("internal");
    expect(markdown).not.toContain("## Assistant");
    expect(markdown).toContain("## You\n\nHello");
  });

  it("folds tool and error activity into one line before the turn's reply", () => {
    const markdown = buildThreadMarkdown({
      ...base,
      messages: [
        { role: "user", text: "Run tests", turnId: TurnId.make("t1") },
        { role: "assistant", text: "All green.", turnId: TurnId.make("t1") },
      ],
      activities: [
        { tone: "tool", summary: "Ran bun test", turnId: TurnId.make("t1") },
        { tone: "info", summary: "ignored", turnId: TurnId.make("t1") },
        { tone: "error", summary: "lint warning", turnId: TurnId.make("t1") },
      ],
    });
    expect(markdown).toContain("_Tools: Ran bun test · error: lint warning_");
    expect(markdown).not.toContain("ignored");
    expect(markdown.indexOf("_Tools:")).toBeLessThan(markdown.indexOf("## Assistant"));
  });

  it("appends proposed plans after the turn's last message", () => {
    const markdown = buildThreadMarkdown({
      ...base,
      messages: [
        { role: "user", text: "Plan it", turnId: TurnId.make("t1") },
        { role: "assistant", text: "Here is my plan.", turnId: TurnId.make("t1") },
      ],
      proposedPlans: [{ planMarkdown: "1. Step one\n2. Step two", turnId: TurnId.make("t1") }],
    });
    expect(markdown).toContain("### Proposed plan\n\n1. Step one\n2. Step two");
    expect(markdown.indexOf("### Proposed plan")).toBeGreaterThan(
      markdown.indexOf("Here is my plan."),
    );
  });

  it("preserves the interleaved order of orphan activity and plan blocks", () => {
    const earlier = TurnId.make("first-orphan");
    const later = TurnId.make("second-orphan");
    const markdown = buildThreadMarkdown({
      ...base,
      activities: [
        { tone: "info", summary: "not printable", turnId: earlier },
        { tone: "tool", summary: "lateral task", turnId: later },
      ],
      proposedPlans: [
        { planMarkdown: " later plan ", turnId: later },
        { planMarkdown: " earlier plan ", turnId: earlier },
      ],
    });
    expect(markdown.split("\n\n").slice(2)).toEqual([
      "### Proposed plan",
      "earlier plan",
      "_Tools: lateral task_",
      "### Proposed plan",
      "later plan\n",
    ]);
  });

  it("keeps plans whose turn has no transcript message", () => {
    const markdown = buildThreadMarkdown({
      ...base,
      proposedPlans: [{ planMarkdown: "Orphan plan", turnId: null }],
    });
    expect(markdown).toContain("### Proposed plan\n\nOrphan plan");
  });

  it("keeps tool and error activity that has no turn after the transcript", () => {
    const markdown = buildThreadMarkdown({
      ...base,
      messages: [{ role: "assistant", text: "Reverted.", turnId: TurnId.make("t1") }],
      activities: [
        { tone: "error", summary: "Setup script failed", turnId: null },
        { tone: "tool", summary: "Reverted checkpoint", turnId: null },
      ],
      proposedPlans: [{ planMarkdown: "Orphan plan", turnId: null }],
    });
    expect(markdown).toContain("_Tools: error: Setup script failed · Reverted checkpoint_");
    expect(markdown.indexOf("_Tools:")).toBeGreaterThan(markdown.indexOf("Reverted."));
    expect(markdown.indexOf("_Tools:")).toBeLessThan(markdown.indexOf("### Proposed plan"));
  });

  it("lists attachment names under the message text", () => {
    const markdown = buildThreadMarkdown({
      ...base,
      messages: [
        {
          role: "user",
          text: "What is wrong here?",
          turnId: TurnId.make("t1"),
          attachments: [
            {
              type: "image",
              id: "a1",
              name: "screenshot.png",
              mimeType: "image/png",
              sizeBytes: 1,
            },
            { type: "image", id: "a2", name: "trace.png", mimeType: "image/png", sizeBytes: 1 },
          ],
        },
      ],
    });
    expect(markdown).toContain(
      "## You\n\nWhat is wrong here?\n\n_Attachments: screenshot.png, trace.png_",
    );
  });

  it("keeps attachment-only messages", () => {
    const markdown = buildThreadMarkdown({
      ...base,
      messages: [
        {
          role: "user",
          text: "  ",
          turnId: TurnId.make("t1"),
          attachments: [
            { type: "image", id: "a1", name: "only.png", mimeType: "image/png", sizeBytes: 1 },
          ],
        },
      ],
    });
    expect(markdown).toContain("## You\n\n_Attachments: only.png_");
  });
});

describe("threadMarkdownFileName", () => {
  it("replaces path-unsafe characters and appends .md", () => {
    expect(threadMarkdownFileName("Fix: login/logout?")).toBe("Fix login logout.md");
  });

  it("falls back to thread.md for empty titles", () => {
    expect(threadMarkdownFileName("   ")).toBe("thread.md");
    expect(threadMarkdownFileName("...")).toBe("thread.md");
  });

  it("caps long titles", () => {
    expect(threadMarkdownFileName("a".repeat(200))).toBe(`${"a".repeat(80)}.md`);
  });
});
