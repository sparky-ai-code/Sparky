import {
  CheckpointRef,
  EnvironmentId,
  EventId,
  MessageId,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  TurnId,
  UNSCOPED_CHAT_PROJECT_ID,
  type OrchestrationThreadActivity,
} from "@sparky/contracts";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { useComposerDraftStore, type DraftId } from "./composerDraftStore";
import {
  handoffChoices,
  handoffScope,
  reviewHandoff,
  THREAD_HANDOFF_MAX_CHARS,
  type HandoffSelection,
} from "./selectiveHandoff";
import { continueWithSelectedContext, type NewDraftOptions } from "./threadHandoff";
import type { Thread, ChatMessage } from "./types";
import { useUiStateStore } from "./uiStateStore";

const at = "2026-03-04T09:02:01.000Z";
const turn = TurnId.make("visible");
const internal = TurnId.make("hidden");
function message(id: string, text: string, extra: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: MessageId.make(id),
    role: "user",
    text,
    turnId: turn,
    streaming: false,
    createdAt: at,
    updatedAt: at,
    ...extra,
  };
}
function activity(
  id: string,
  options: Partial<OrchestrationThreadActivity> = {},
): OrchestrationThreadActivity {
  return {
    id: EventId.make(id),
    tone: "tool",
    kind: "tool.completed",
    summary: "Never copy this raw summary",
    payload: {
      itemType: "command_execution",
      status: "completed",
      detail: "private stdout",
      data: { toolCallId: "private-call", command: "private script", item: { exitCode: 0 } },
    },
    turnId: turn,
    createdAt: at,
    ...options,
  };
}
function checkpoint(...paths: string[]): Thread["checkpoints"][number] {
  return {
    turnId: turn,
    status: "ready",
    completedAt: at,
    checkpointTurnCount: 1,
    checkpointRef: CheckpointRef.make("ref"),
    assistantMessageId: null,
    files: paths.map((path) => ({ path, additions: 1, deletions: 0, kind: "edited" })),
  };
}
function thread(extra: Partial<Thread> = {}): Thread {
  return {
    environmentId: EnvironmentId.make("east"),
    projectId: ProjectId.make("app"),
    id: ThreadId.make("source"),
    title: "Do not forward this title",
    modelSelection: { model: "model-a", instanceId: ProviderInstanceId.make("provider-a") },
    branch: "fix",
    worktreePath: "/work/fix",
    interactionMode: "plan",
    runtimeMode: "full-access",
    archivedAt: null,
    deletedAt: null,
    createdAt: at,
    updatedAt: at,
    latestTurn: null,
    messages: [message("1", "Rework unrelated styling"), message("2", "Keep the API stable")],
    proposedPlans: [],
    checkpoints: [checkpoint("src/api.ts")],
    activities: [activity("1")],
    session: null,
    ...extra,
  };
}
function pick(source: Thread, choices = handoffChoices(source)): HandoffSelection {
  return { scope: handoffScope(source), assignment: "Review only.", choices };
}
function prompt(source: Thread, selection = pick(source)): string {
  const result = reviewHandoff(source, selection);
  if ("issue" in result) throw new Error(result.issue);
  return result.prompt;
}

describe("selective handoff", () => {
  it("carries only the checked correction and separates quoted history from the next assignment", () => {
    const source = thread({
      messages: [
        message("1", "Unrelated redesign"),
        message("2", "Check only\n## Keep this as text."),
      ],
    });
    const selection = pick(source, handoffChoices(source).slice(0, 1));
    expect(prompt(source, selection)).toBe(
      "## Selected history\n\nReference only. This does not authorize replaying actions.\n\n### Latest user message\n\n> Check only\n> ## Keep this as text.\n\n## New task\n\nReview only.",
    );
  });

  it("does not offer system turns, placeholders, streaming text or sibling hidden replies", () => {
    const source = thread({
      messages: [
        message("safe", "Visible"),
        message("empty", "  "),
        message("live", "Streaming", { streaming: true }),
        message("s", "Internal", { role: "system" }),
        message("h", "Hidden", { turnId: internal, hidden: true }),
        message("r", "Sibling", { turnId: internal, role: "assistant" }),
      ],
    });
    expect(
      handoffChoices(source)
        .filter((item) => item.group === "Messages")
        .map((item) => item.text),
    ).toEqual(["Visible"]);
  });

  it("rejects unscoped, archived, deleted and pending-internal source contexts", () => {
    for (const extra of [
      { projectId: UNSCOPED_CHAT_PROJECT_ID },
      { archivedAt: at },
      { deletedAt: at },
      { pendingTurnHidden: true },
    ]) {
      expect(handoffChoices(thread(extra))).toEqual([]);
    }
  });

  it("excludes tool statuses and file references with unknown or now-hidden parent turns", () => {
    const source = thread({
      hiddenTurnIds: [internal],
      activities: [
        activity("1", { turnId: internal }),
        activity("2", { turnId: null }),
        activity("3", { turnId: TurnId.make("orphan") }),
      ],
      checkpoints: [
        { ...checkpoint("hidden.ts"), turnId: internal },
        { ...checkpoint("orphan.ts"), turnId: TurnId.make("orphan") },
        { ...checkpoint("missing.ts"), status: "missing" },
      ],
    });
    expect(handoffChoices(source).every((choice) => choice.group === "Messages")).toBe(true);
  });

  it("offers only unique non-sensitive project-relative checkpoint paths, never file contents", () => {
    const paths = [
      "src/api.ts",
      "/etc/private",
      "../private",
      "src/../private",
      "C:\\private",
      ".env",
      "src/.env.local",
      "deploy/key.pem",
      "credentials.json",
      "id_rsa",
      "other\n## Heading",
      "https://example.com/",
      "src/api.ts",
    ];
    const source = thread({ checkpoints: [checkpoint(...paths), checkpoint("src/api.ts")] });
    expect(
      handoffChoices(source)
        .filter((item) => item.group === "File references")
        .map((item) => item.text),
    ).toEqual(["src/api.ts"]);
  });

  it("keeps credential-shaped messages and bidi controls out of the picker and draft", () => {
    const source = thread({
      messages: [
        message("1", "A safe earlier message"),
        message("2", "api_key = testing"),
        message("3", "Bearer xxx"),
        message("4", "https://test:example@example.com/test"),
        message("5", "Invisible\u202e"),
        message("6", "-----BEGIN PRIVATE KEY-----"),
        message("7", "API key: sample"),
        message("8", "private key=sample"),
        message("9", "sk_sample_for_testing"),
      ],
    });
    const choices = handoffChoices(source).filter((item) => item.group === "Messages");
    expect(choices.map((item) => item.text)).toEqual(["A safe earlier message"]);
    expect(choices[0]?.label).toBe("User");
    expect(
      reviewHandoff(source, { ...pick(source), assignment: "password=example" }),
    ).toHaveProperty("issue");
  });

  it("reports a completed check without copying the command, raw transcript, IDs or hidden titles", () => {
    const draft = prompt(thread());
    expect(draft).toContain("Reported exit code 0.");
    expect(draft).not.toMatch(
      /private|summary|provider-a|forward this title|work\/fix|private-call/,
    );
  });

  it("preserves an interrupted change as unconfirmed without automatically replaying it", () => {
    const source = thread({
      activities: [
        activity("1", {
          kind: "tool.updated",
          payload: {
            itemType: "file_change",
            status: "stopped",
            data: { toolCallId: "edit", rawInput: "private write" },
          },
        }),
      ],
    });
    const draft = prompt(source);
    expect(draft).toContain("File change");
    expect(draft).toContain("Interrupted; outcome unconfirmed.");
    expect(draft).not.toContain("private write");
  });

  it("keeps uncertain, declined and failed tools distinct rather than inferring success", () => {
    const source = thread({
      activities: [undefined, "declined", "failed", "completed"].map((status, index) =>
        activity(String(index), {
          payload: { itemType: "command_execution", status, data: { toolCallId: String(index) } },
        }),
      ),
    });
    const draft = prompt(source);
    expect(draft).toContain("No confirmed result");
    expect(draft).toContain("Declined; no permission to retry");
    expect(draft).toContain("Reported failure.");
    expect(draft).toContain("not independently verified");
  });

  it("resolves interleaved tool updates by turn and call, not event arrival order", () => {
    const newer = TurnId.make("newer");
    const source = thread({
      messages: [message("1", "Visible"), message("2", "Also visible", { turnId: newer })],
      activities: [
        activity("end", { sequence: 7 }),
        activity("start", { sequence: 2, kind: "tool.started" }),
        activity("other", { turnId: newer, kind: "tool.started" }),
      ],
    });
    const rows = handoffChoices(source).filter((item) => item.group === "Tool status");
    expect(rows.map((item) => item.text)).toEqual([
      "No confirmed result; check before retrying.",
      "Reported exit code 0.",
    ]);
  });

  it("locks ten handoffs to the reviewed project, thread, host, checkout and model", () => {
    for (let i = 0; i < 10; i++) {
      const source = thread({
        id: ThreadId.make("worker-" + i),
        projectId: ProjectId.make("project-" + (i % 2)),
      });
      const selection = pick(source);
      expect(reviewHandoff(source, selection)).toHaveProperty("prompt");
      for (const extra of [
        { id: ThreadId.make("other") },
        { projectId: ProjectId.make("other") },
        { environmentId: EnvironmentId.make("west") },
        { branch: "main" },
        { worktreePath: "/different" },
        { modelSelection: { ...source.modelSelection, model: "model-b" } },
        {
          modelSelection: {
            ...source.modelSelection,
            instanceId: ProviderInstanceId.make("provider-b"),
          },
        },
      ]) {
        expect(reviewHandoff({ ...source, ...extra }, selection)).toHaveProperty("issue");
      }
    }
  });

  it("invalidates stale selections when a correction, file, or result changes or disappears", () => {
    const source = thread();
    for (const extra of [
      { messages: [message("2", "New correction")] },
      { checkpoints: [] },
      { activities: [activity("1", { tone: "error" })] },
      { hiddenTurnIds: [turn] },
    ]) {
      expect(reviewHandoff({ ...source, ...extra }, pick(source))).toHaveProperty("issue");
    }
  });

  it("rejects duplicate, fabricated or empty selections at draft creation", () => {
    const source = thread();
    const row = handoffChoices(source)[0]!;
    for (const choices of [
      [],
      [row, row],
      [{ ...row, text: "A different message" }],
      [{ ...row, key: "unknown" }],
    ]) {
      expect(reviewHandoff(source, pick(source, choices))).toHaveProperty("issue");
    }
  });

  it("refuses an oversized brief as a whole rather than truncating a correction", () => {
    const source = thread();
    const base = pick(source);
    const room = THREAD_HANDOFF_MAX_CHARS - prompt(source).length;
    const exact = { ...base, assignment: base.assignment + "字".repeat(room) };
    expect(prompt(source, exact)).toHaveLength(THREAD_HANDOFF_MAX_CHARS);
    expect(reviewHandoff(source, { ...exact, assignment: exact.assignment + "字" })).toHaveProperty(
      "issue",
    );
  });
});

describe("reviewed local draft creation", () => {
  beforeEach(() => {
    useComposerDraftStore.setState({
      draftsByThreadKey: {},
      draftThreadsByThreadKey: {},
      logicalProjectDraftThreadKeyByLogicalProjectKey: {},
    });
    useUiStateStore.setState({ threadContinuedFromById: {} });
  });

  it("makes a fresh approval-required draft exactly matching the preview with no resume pointer", async () => {
    const source = thread();
    const draftId = "local-preview" as DraftId;
    const threadId = ThreadId.make("fresh");
    const selection = pick(source);
    const handleNewThread = vi.fn(
      async (
        ref: { environmentId: Thread["environmentId"]; projectId: Thread["projectId"] },
        options: NewDraftOptions,
      ) => {
        useComposerDraftStore
          .getState()
          .setLogicalProjectDraftThreadId("shared", ref, draftId, { threadId });
        options.onDraftCreated?.({ draftId, threadId });
      },
    );
    await expect(
      continueWithSelectedContext({
        thread: source,
        selection,
        handleNewThread,
        logicalProjectKey: "shared",
      }),
    ).resolves.toEqual({ started: true });
    expect(handleNewThread).toHaveBeenCalledOnce();
    expect(handleNewThread).toHaveBeenCalledWith(
      { environmentId: source.environmentId, projectId: source.projectId },
      expect.objectContaining({ branch: "fix", worktreePath: "/work/fix", forceNew: true }),
    );
    const draft = useComposerDraftStore.getState().getComposerDraft(draftId);
    expect(draft?.prompt).toBe(prompt(source, selection));
    expect(draft?.runtimeMode).toBe("approval-required");
    expect(draft?.interactionMode).toBe("plan");
    expect(draft?.activeProvider).toBe(source.modelSelection.instanceId);
    expect(useUiStateStore.getState().threadContinuedFromById.fresh).toEqual({
      environmentId: source.environmentId,
      threadId: source.id,
      title: "Source chat",
    });
  });

  it("drops both the source options and inherited same-model options from a portable draft", async () => {
    const provider = ProviderInstanceId.make("configured");
    const source = thread({
      modelSelection: {
        model: "model-b",
        instanceId: provider,
        options: [{ id: "reasoningEffort", value: "low" }],
      },
    });
    const draftId = "portable" as DraftId;
    const threadId = ThreadId.make("new");
    const store = useComposerDraftStore.getState();
    const result = await continueWithSelectedContext({
      thread: source,
      selection: pick(source),
      logicalProjectKey: "shared",
      handleNewThread: async (ref, options) => {
        store.setLogicalProjectDraftThreadId("shared", ref, draftId, { threadId });
        store.setModelSelection(draftId, {
          model: "model-b",
          instanceId: provider,
          options: [{ id: "reasoningEffort", value: "high" }],
        });
        options.onDraftCreated?.({ draftId, threadId });
      },
    });
    expect(result).toEqual({ started: true });
    const draft = useComposerDraftStore.getState().getComposerDraft(draftId);
    expect(draft?.modelSelectionByProvider[provider]).toEqual({
      model: "model-b",
      instanceId: provider,
    });
    expect(source.modelSelection.options).toEqual([{ id: "reasoningEffort", value: "low" }]);
  });

  it("does not create a draft if a selected item is hidden before confirmation", async () => {
    const source = thread();
    const handleNewThread = vi.fn();
    await expect(
      continueWithSelectedContext({
        thread: { ...source, hiddenTurnIds: [turn] },
        selection: pick(source),
        handleNewThread,
        logicalProjectKey: "shared",
      }),
    ).resolves.toHaveProperty("issue");
    expect(handleNewThread).not.toHaveBeenCalled();
  });

  it("preserves an unsent sibling draft sharing the same logical project slot", async () => {
    const source = thread();
    const other = "sibling" as DraftId;
    const store = useComposerDraftStore.getState();
    store.setLogicalProjectDraftThreadId(
      "shared",
      { environmentId: EnvironmentId.make("west"), projectId: ProjectId.make("other") },
      other,
      { threadId: ThreadId.make("other") },
    );
    store.setPrompt(other, "Do not replace");
    const handleNewThread = vi.fn();
    await expect(
      continueWithSelectedContext({
        thread: source,
        selection: pick(source),
        handleNewThread,
        logicalProjectKey: "shared",
      }),
    ).resolves.toHaveProperty("issue");
    expect(handleNewThread).not.toHaveBeenCalled();
    expect(useComposerDraftStore.getState().getComposerDraft(other)?.prompt).toBe("Do not replace");
  });
});
