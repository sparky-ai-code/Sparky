import {
  EnvironmentId,
  ProjectId,
  ThreadId,
  UNSCOPED_CHAT_PROJECT_ID,
  type ModelSelection,
} from "@sparky/contracts";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { type DraftId, useComposerDraftStore } from "./composerDraftStore";
import {
  THREAD_HANDOFF_MAX_CHARS,
  buildThreadHandoffBrief,
  canContinueThreadInNewDraft,
  clipText,
  continueThreadInNewDraft,
  type NewDraftOptions,
} from "./threadHandoff";
import { useUiStateStore } from "./uiStateStore";

const checkpoint = (...paths: string[]) => ({ files: paths.map((path) => ({ path })) });

describe("buildThreadHandoffBrief", () => {
  it("writes the sections in order", () => {
    const brief = buildThreadHandoffBrief({
      title: "Fix login",
      messages: [
        { role: "user", text: "Make login work" },
        { role: "assistant", text: "Done, see the diff." },
      ],
      proposedPlans: [{ planMarkdown: "# Login plan\n\n1. Fix the token refresh" }],
      checkpoints: [checkpoint("src/auth.ts")],
    });

    const headings = [
      "Continued from: Fix login",
      "## Goal",
      "## Plan",
      "## Files changed",
      "## Last reply",
    ].map((heading) => brief.indexOf(heading));
    expect(headings.every((index) => index >= 0)).toBe(true);
    expect([...headings].sort((a, b) => a - b)).toEqual(headings);
    expect(brief).toContain("## Plan\n\n1. Fix the token refresh");
    expect(brief).toContain("- src/auth.ts");
  });

  it("uses the first visible user message and the last non-empty assistant reply", () => {
    const brief = buildThreadHandoffBrief({
      title: "Goals",
      messages: [
        { role: "user", text: "first goal" },
        { role: "assistant", text: "old reply" },
        { role: "user", text: "inbox ping", hidden: true },
        { role: "assistant", text: "   " },
        { role: "assistant", text: "latest reply" },
      ],
      proposedPlans: [],
      checkpoints: [],
    });

    expect(brief).toContain("first goal");
    expect(brief).toContain("latest reply");
    expect(brief).not.toContain("old reply");
    expect(brief).not.toContain("inbox ping");
  });

  it("uses the title as the goal when the loaded window may be truncated", () => {
    const messages = Array.from({ length: 100 }, (_, index) => ({
      role: index % 2 === 0 ? "user" : "assistant",
      text: index === 0 ? "original request" : `follow-up ${index}`,
    }));
    const brief = buildThreadHandoffBrief({
      title: "Original request",
      messages,
      proposedPlans: [],
      checkpoints: [],
    });

    expect(brief).toContain("## Goal\n\nOriginal request");
    expect(brief).not.toContain("original request\n");
    expect(brief).not.toContain("follow-up 2");
  });

  it("uses only the latest plan and drops its heading", () => {
    const brief = buildThreadHandoffBrief({
      title: "Plans",
      messages: [],
      proposedPlans: [
        { planMarkdown: "# Old\n\nold steps" },
        { planMarkdown: "# New\n\nnew steps" },
      ],
      checkpoints: [],
    });

    expect(brief).toContain("new steps");
    expect(brief).not.toContain("old steps");
    expect(brief).not.toContain("# New");
  });

  it("leaves out sections that have no content", () => {
    const brief = buildThreadHandoffBrief({
      title: "Quiet",
      messages: [],
      proposedPlans: [],
      checkpoints: [],
    });

    expect(brief).toBe("Continued from: Quiet");
  });

  it("lists each changed file once across checkpoints", () => {
    const brief = buildThreadHandoffBrief({
      title: "Files",
      messages: [],
      proposedPlans: [],
      checkpoints: [checkpoint("a.ts", "b.ts"), checkpoint("b.ts")],
    });

    expect(brief.match(/- b\.ts/g)).toHaveLength(1);
    expect(brief).toContain("- a.ts");
  });

  it("caps the file list and says how many files were left out", () => {
    const paths = Array.from(
      { length: 300 },
      (_, index) => `packages/some-long-package-name/src/module-${index}/file-${index}.ts`,
    );
    const brief = buildThreadHandoffBrief({
      title: "Many files",
      messages: [],
      proposedPlans: [],
      checkpoints: [checkpoint(...paths)],
    });

    expect(brief).toMatch(/- …and \d+ more/);
    expect(brief.length).toBeLessThanOrEqual(THREAD_HANDOFF_MAX_CHARS);
  });

  it("keeps the whole brief under the size cap", () => {
    const huge = "x".repeat(50_000);
    const paths = Array.from({ length: 500 }, (_, index) => `f${index}-${huge.slice(0, 40)}`);
    const brief = buildThreadHandoffBrief({
      title: "Huge",
      messages: [
        { role: "user", text: huge },
        { role: "assistant", text: huge },
      ],
      proposedPlans: [{ planMarkdown: `# Plan\n\n${huge}` }],
      checkpoints: [checkpoint(...paths)],
    });

    expect(brief.length).toBeLessThanOrEqual(THREAD_HANDOFF_MAX_CHARS);
    expect(brief).toContain("…");
  });
});

describe("clipText", () => {
  it("returns short text unchanged and ends long text with an ellipsis", () => {
    expect(clipText("abc", 4)).toBe("abc");
    expect(clipText("abcdef", 4)).toBe("abc…");
  });
});

describe("canContinueThreadInNewDraft", () => {
  const projectId = ProjectId.make("project-1");

  it("needs at least one message in a project thread", () => {
    expect(canContinueThreadInNewDraft({ projectId, messages: [] })).toBe(false);
    expect(canContinueThreadInNewDraft({ projectId, messages: [{}] })).toBe(true);
  });

  it("is not offered for the project-free chat", () => {
    expect(
      canContinueThreadInNewDraft({ projectId: UNSCOPED_CHAT_PROJECT_ID, messages: [{}] }),
    ).toBe(false);
  });
});

describe("continueThreadInNewDraft", () => {
  beforeEach(() => {
    useUiStateStore.setState({ threadContinuedFromById: {} });
  });

  it("opens a forced draft on the same worktree with the brief and model selection", async () => {
    const environmentId = EnvironmentId.make("env-1");
    const modelSelection = { instanceId: "sparky", model: "model-a" } as unknown as ModelSelection;
    const handleNewThread = vi.fn(async (_projectRef: unknown, options: NewDraftOptions) => {
      options.onDraftCreated?.({
        draftId: "draft-continue" as DraftId,
        threadId: ThreadId.make("thread-continue"),
      });
    });

    await continueThreadInNewDraft({
      thread: {
        id: ThreadId.make("thread-source"),
        environmentId,
        projectId: ProjectId.make("project-1"),
        title: "Source thread",
        branch: "feature/x",
        worktreePath: "/work/feature-x",
        modelSelection,
        messages: [{ role: "user", text: "Ship the feature" }],
        proposedPlans: [],
        checkpoints: [],
      },
      handleNewThread,
    });

    expect(handleNewThread).toHaveBeenCalledWith(
      expect.objectContaining({ environmentId, projectId: "project-1" }),
      expect.objectContaining({
        forceNew: true,
        envMode: "worktree",
        branch: "feature/x",
        worktreePath: "/work/feature-x",
      }),
    );
    const draft = useComposerDraftStore
      .getState()
      .getComposerDraft("draft-continue" as DraftId);
    expect(draft?.prompt).toContain("Continued from: Source thread");
    expect(draft?.prompt).toContain("Ship the feature");
    expect(useUiStateStore.getState().threadContinuedFromById["thread-continue"]).toEqual({
      environmentId,
      threadId: "thread-source",
      title: "Source thread",
    });
  });
});
