import {
  THREAD_MESSAGE_WINDOW_SIZE,
  UNSCOPED_CHAT_PROJECT_ID,
  type EnvironmentId,
  type ModelSelection,
  type ProjectId,
  type ScopedProjectRef,
  type ThreadId,
} from "@sparky/contracts";
import { scopeProjectRef } from "@sparky/client-runtime/environment";
import {
  type DraftId,
  type DraftThreadEnvMode,
  hasUnsentDraftContentForProject,
  useComposerDraftStore,
} from "./composerDraftStore";
import { stripDisplayedPlanMarkdown } from "./proposedPlan";
import { useUiStateStore } from "./uiStateStore";
import { reviewHandoff, THREAD_HANDOFF_MAX_CHARS, type HandoffSelection } from "./selectiveHandoff";
import type { Thread } from "./types";

export { THREAD_HANDOFF_MAX_CHARS };

/** Context usage above this percentage highlights the "Continue in new thread" button. */
export const CONTINUE_IN_NEW_THREAD_HIGHLIGHT_PERCENT = 80;

const TITLE_MAX_CHARS = 200;
const GOAL_MAX_CHARS = 800;
const PLAN_MAX_CHARS = 2000;
const FILES_MAX_CHARS = 1500;
const REPLY_MAX_CHARS = 1200;

export interface ThreadHandoffMessage {
  readonly role: string;
  readonly text: string;
  readonly hidden?: boolean | undefined;
}

export interface ThreadHandoffSource {
  readonly title: string;
  readonly messages: ReadonlyArray<ThreadHandoffMessage>;
  /**
   * Number of messages loaded before hidden messages were filtered out. Callers that hide
   * messages must pass this; otherwise a full window that contains hidden messages looks
   * partial, and a later follow-up can be used as the goal.
   */
  readonly loadedMessageCount?: number | undefined;
  readonly proposedPlans: ReadonlyArray<{ readonly planMarkdown: string }>;
  readonly checkpoints: ReadonlyArray<{
    readonly files: ReadonlyArray<{ readonly path: string }>;
  }>;
}

export interface ContinueThreadSource extends ThreadHandoffSource {
  readonly id: ThreadId;
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly branch: string | null;
  readonly worktreePath: string | null;
  readonly modelSelection: ModelSelection;
}

export interface NewDraftOptions {
  readonly branch?: string | null;
  readonly worktreePath?: string | null;
  readonly envMode?: DraftThreadEnvMode;
  readonly forceNew?: boolean;
  readonly onDraftCreated?: (draft: { draftId: DraftId; threadId: ThreadId }) => void;
}

export type NewDraftHandler = (
  projectRef: ScopedProjectRef,
  options: NewDraftOptions,
) => Promise<void>;

export function clipText(text: string, maxChars: number): string {
  if (text.length <= maxChars) {
    return text;
  }
  return `${text.slice(0, maxChars - 1).trimEnd()}…`;
}

function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function collectChangedFiles(source: ThreadHandoffSource): string[] {
  const seen = new Set<string>();
  const files: string[] = [];
  for (const checkpoint of source.checkpoints) {
    for (const file of checkpoint.files) {
      if (!seen.has(file.path)) {
        seen.add(file.path);
        files.push(file.path);
      }
    }
  }
  return files;
}

function formatChangedFiles(files: ReadonlyArray<string>): string {
  const lines: string[] = [];
  let usedChars = 0;
  for (const [index, path] of files.entries()) {
    const line = `- ${path}`;
    if (usedChars + line.length > FILES_MAX_CHARS) {
      lines.push(`- …and ${files.length - index} more`);
      break;
    }
    lines.push(line);
    usedChars += line.length + 1;
  }
  return lines.join("\n");
}

function section(heading: string, body: string): string {
  return `## ${heading}\n\n${body}`;
}

/**
 * Builds the Markdown brief that seeds a new thread. Sections, in order: the
 * "Continued from" line, the original goal, the latest plan, the files changed,
 * and the last assistant reply. Empty sections are left out.
 */
export function buildThreadHandoffBrief(source: ThreadHandoffSource): string {
  const visibleMessages = source.messages.filter(
    (message) => message.hidden !== true && message.text.trim().length > 0,
  );
  const firstUserMessage = visibleMessages.find((message) => message.role === "user");
  const lastAssistantMessage = visibleMessages.findLast((message) => message.role === "assistant");
  const latestPlan = source.proposedPlans.at(-1);
  const planBody = latestPlan ? stripDisplayedPlanMarkdown(latestPlan.planMarkdown).trim() : "";
  const files = collectChangedFiles(source);

  // Long threads load only their newest THREAD_MESSAGE_WINDOW_SIZE messages, so the first
  // loaded user message may be a later follow-up. A full window of that size means the
  // thread may be truncated; the title was seeded from the original request, so use it.
  const loadedCount = source.loadedMessageCount ?? source.messages.length;
  const historyMayBeTruncated = loadedCount >= THREAD_MESSAGE_WINDOW_SIZE;
  const goalText = historyMayBeTruncated
    ? collapseWhitespace(source.title)
    : firstUserMessage?.text.trim();

  const parts: string[] = [
    `Continued from: ${clipText(collapseWhitespace(source.title), TITLE_MAX_CHARS)}`,
  ];
  if (goalText) {
    parts.push(section("Goal", clipText(goalText, GOAL_MAX_CHARS)));
  }
  if (planBody.length > 0) {
    parts.push(section("Plan", clipText(planBody, PLAN_MAX_CHARS)));
  }
  if (files.length > 0) {
    parts.push(section("Files changed", formatChangedFiles(files)));
  }
  if (lastAssistantMessage) {
    parts.push(
      section("Last reply", clipText(lastAssistantMessage.text.trim(), REPLY_MAX_CHARS)),
    );
  }
  return clipText(parts.join("\n\n"), THREAD_HANDOFF_MAX_CHARS);
}

/** Threads without messages, and the project-free chat, have nothing to hand off. */
export function canContinueThreadInNewDraft(thread: {
  readonly projectId: ProjectId;
  readonly messages: ReadonlyArray<unknown>;
}): boolean {
  return thread.messages.length > 0 && thread.projectId !== UNSCOPED_CHAT_PROJECT_ID;
}

/**
 * Opens a local draft on the source thread's project, branch and worktree, with the
 * handoff brief in the composer and the model selection copied over. Nothing is sent.
 * Returns false, and changes nothing, when the project already has an unsent draft
 * with content, because a new draft would replace it.
 */
export async function continueThreadInNewDraft(input: {
  thread: ContinueThreadSource;
  handleNewThread: NewDraftHandler;
  /**
   * Logical key of the source project. Projects that share a repository can map to one
   * draft slot, so an unsent draft in a sibling project must also block the continuation.
   */
  logicalProjectKey?: string | undefined;
}): Promise<boolean> {
  return openHandoffDraft(input, buildThreadHandoffBrief(input.thread));
}

/** New, opt-in path. The standard one-click continuation stays unchanged. */
export async function continueWithSelectedContext(input: {
  thread: Thread;
  selection: HandoffSelection;
  handleNewThread: NewDraftHandler;
  logicalProjectKey: string;
}): Promise<{ issue: string } | { started: true }> {
  const review = reviewHandoff(input.thread, input.selection);
  if ("issue" in review) return review;
  const started = await openHandoffDraft(input, review.prompt, input.thread.interactionMode);
  return started ? { started: true } : { issue: "Send or clear the existing project draft first." };
}

async function openHandoffDraft(
  input: {
    thread: ContinueThreadSource;
    handleNewThread: NewDraftHandler;
    logicalProjectKey?: string | undefined;
  },
  brief: string,
  reviewedMode?: Thread["interactionMode"],
): Promise<boolean> {
  const { thread } = input;
  const projectRef = scopeProjectRef(thread.environmentId, thread.projectId);
  if (hasUnsentDraftContentForProject(projectRef, input.logicalProjectKey)) {
    return false;
  }
  await input.handleNewThread(projectRef, {
    branch: thread.branch,
    worktreePath: thread.worktreePath,
    envMode: thread.worktreePath ? "worktree" : "local",
    forceNew: true,
    onDraftCreated: ({ draftId, threadId }) => {
      const draftStore = useComposerDraftStore.getState();
      draftStore.setPrompt(draftId, brief);
      if (reviewedMode !== undefined) {
        // Carry plan mode, never a prior provider's permission grants or cursor.
        draftStore.setRuntimeMode(draftId, "approval-required");
        draftStore.setInteractionMode(draftId, reviewedMode);
        draftStore.setDraftThreadContext(draftId, {
          runtimeMode: "approval-required",
          interactionMode: reviewedMode,
        });
      }
      // Replace inherited sticky options too: the source's own options are kept when present,
      // and cleared when it has none.
      draftStore.setModelSelection(
        draftId,
        reviewedMode === undefined
          ? thread.modelSelection
          : { model: thread.modelSelection.model, instanceId: thread.modelSelection.instanceId },
        { replaceOptions: true },
      );
      useUiStateStore.getState().setThreadContinuedFrom(threadId, {
        environmentId: thread.environmentId,
        threadId: thread.id,
        title: reviewedMode === undefined ? thread.title : "Source chat",
      });
    },
  });
  return true;
}
