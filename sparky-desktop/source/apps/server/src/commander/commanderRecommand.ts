/**
 * Re-command: regenerate a Commander thread with a summary.
 *
 * The current Commander is asked, in a hidden turn, to summarise the thread: the work
 * done, the agents running now, what to continue, and how to respond to the user. A
 * new Commander thread is then created, and it gets that summary, the last message and
 * a few recent messages in a hidden handover turn. Once that turn finishes, the new
 * thread takes over the memory file, activity log, icon and triggers of the old one.
 * The old thread is backed up (kept, inactive, linked to the new one), never deleted.
 *
 * The request runs silently. Its progress is published to subscribers as
 * `CommanderRecommandEvent`s: "running", then "done" or "failed".
 *
 * The handler is pure orchestration over injected ports, so the composition root
 * (commanderAutomationLayer) wires it to the real store, engine and automation.
 *
 * @module commander/commanderRecommand
 */
import {
  CommanderError,
  type CommanderRecommandEvent,
  type CommanderRecommandResult,
  type ModelSelection,
} from "@sparky/contracts";
import * as Schema from "effect/Schema";

/** Messages kept from the old thread for the handover, the last one included. */
export const RECOMMAND_RECENT_MESSAGE_COUNT = 5;
/** Longest text kept for one message in the handover. */
export const RECOMMAND_MESSAGE_CHAR_LIMIT = 4000;
/** Reads of the old thread for messages sent while the replacement is prepared, before the hand-over commits. */
export const RECOMMAND_CATCH_UP_ROUNDS = 3;

/** The part of a thread that re-command reads. */
export interface RecommandThreadSnapshot {
  readonly title: string;
  readonly projectId: string;
  readonly runtimeMode: string;
  readonly modelSelection: ModelSelection;
  readonly branch: string | null;
  readonly worktreePath: string | null;
  readonly messages: ReadonlyArray<{
    /** Message id from the read model. Needed to tell messages accepted later apart. */
    readonly id?: string | undefined;
    readonly role: string;
    readonly text: string;
    readonly hidden?: boolean | undefined;
  }>;
}

export interface RecommandNewThread {
  readonly threadId: string;
  readonly projectId: string;
  readonly title: string;
  readonly modelSelection: ModelSelection;
  readonly runtimeMode: string;
  readonly branch: string | null;
  readonly worktreePath: string | null;
}

/** Ports the handler needs. The composition root supplies the real implementations. */
export interface RecommandPorts {
  /** The thread from the read model, or null when it does not exist. */
  readonly readThread: (threadId: string) => Promise<RecommandThreadSnapshot | null>;
  /** True when the thread is an active Commander. */
  readonly isActive: (threadId: string) => Promise<boolean>;
  /** Send one hidden turn to a Commander and resolve with its reply. */
  readonly ask: (commanderId: string, text: string) => Promise<string>;
  /** Create the new Commander thread. */
  readonly createThread: (input: RecommandNewThread) => Promise<void>;
  /** Hand the Commander role, memory, activity log and icon to the new thread. */
  readonly handOver: (fromThreadId: string, toThreadId: string) => Promise<unknown>;
  /** Move the old thread's triggers and background threads to the new thread. */
  readonly moveTriggers: (fromThreadId: string, toThreadId: string) => Promise<void>;
  /** Undo `handOver`, for when the trigger move fails after the hand-over committed. */
  readonly undoHandOver: (fromThreadId: string, toThreadId: string) => Promise<unknown>;
  readonly newId: () => string;
  /** Current time as an ISO-8601 string. */
  readonly now: () => string;
}

type RecommandListener = (event: CommanderRecommandEvent) => void;

const listeners = new Set<RecommandListener>();

/** Subscribe to re-command status events. Returns the unsubscribe function. */
export function subscribeCommanderRecommand(listener: RecommandListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function publish(event: CommanderRecommandEvent): void {
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // A broken subscriber must not stop the other subscribers or the request.
    }
  }
}

/** The prompt that asks the current Commander for the summary. */
export function buildRecommandSummaryPrompt(): string {
  return [
    "The user wants to start a fresh Commander thread that carries this one forward.",
    "Write a handover summary of this thread for the next Commander. Use these four headings, in this order:",
    "1. Work done: what has been completed so far.",
    "2. Agents running now: each background agent still working, and what it is doing.",
    "3. What to continue: the open items the next Commander must pick up.",
    "4. How to respond to the user: tone, preferences, and what to say first.",
    "Reply with the summary only.",
  ].join("\n");
}

function clip(text: string): string {
  const trimmed = text.trim();
  return trimmed.length <= RECOMMAND_MESSAGE_CHAR_LIMIT
    ? trimmed
    : `${trimmed.slice(0, RECOMMAND_MESSAGE_CHAR_LIMIT)}\n[...truncated]`;
}

/**
 * The last visible message and up to a few messages before it, oldest first.
 * Hidden Commander-internal turns and empty messages are skipped.
 */
export function recentVisibleMessages(
  messages: RecommandThreadSnapshot["messages"],
): ReadonlyArray<{ readonly role: string; readonly text: string }> {
  const visible = messages
    .filter((message) => message.hidden !== true && message.text.trim().length > 0)
    .map((message) => ({ role: message.role, text: clip(message.text) }));
  return visible.slice(-RECOMMAND_RECENT_MESSAGE_COUNT);
}

/** The hidden handover turn sent to the new thread. */
export function buildHandoverText(input: {
  readonly summary: string;
  readonly messages: RecommandThreadSnapshot["messages"];
}): string {
  const recent = recentVisibleMessages(input.messages);
  const transcript =
    recent.length === 0
      ? "(No earlier messages.)"
      : recent.map((message) => `[${message.role}]\n${message.text}`).join("\n\n");
  return [
    "<re-command-handover>",
    "This thread replaces an earlier Commander thread that was regenerated with re-command. The earlier thread is kept as a backup. Continue its work from the summary below.",
    "<summary>",
    input.summary.trim(),
    "</summary>",
    "<recent-messages>",
    transcript,
    "</recent-messages>",
    "</re-command-handover>",
    "",
    "Reply in one or two sentences to confirm you have the context. Do not repeat the summary.",
  ].join("\n");
}

/**
 * Visible user messages in `after` that `before` did not have. The read model prunes old
 * messages, so positions shift and the ids are what identify a message.
 */
export function userMessagesAcceptedSince(
  before: RecommandThreadSnapshot["messages"],
  after: RecommandThreadSnapshot["messages"],
): ReadonlyArray<{ readonly role: string; readonly text: string }> {
  const known = new Set<string>();
  for (const message of before) {
    if (message.id !== undefined) known.add(message.id);
  }
  return after
    .filter(
      (message) =>
        message.id !== undefined &&
        !known.has(message.id) &&
        message.role === "user" &&
        message.hidden !== true &&
        message.text.trim().length > 0,
    )
    .map((message) => ({ role: message.role, text: clip(message.text) }));
}

/** The hidden turn that gives the new thread the messages sent to the old one during the summary. */
export function buildCatchUpText(messages: ReadonlyArray<{ readonly role: string; readonly text: string }>): string {
  return [
    "<re-command-catch-up>",
    "While the earlier thread was being regenerated, the user sent these messages to it. They were not in the handover, so take them into account.",
    ...messages.map((message) => `[${message.role}]\n${message.text}`),
    "</re-command-catch-up>",
    "",
    "Reply in one sentence to confirm you have them.",
  ].join("\n");
}

function asCommanderError(cause: unknown): CommanderError {
  if (Schema.is(CommanderError)(cause)) return cause;
  return new CommanderError({
    operation: "recommand",
    reason: "storage",
    message: cause instanceof Error ? cause.message : String(cause),
  });
}

/** Commanders with a re-command in progress. A second request for one of them is refused. */
const inFlight = new Set<string>();

/** Build the re-command handler over the given ports. */
export function makeCommanderRecommandHandler(
  ports: RecommandPorts,
): (threadId: string) => Promise<CommanderRecommandResult> {
  return async (threadId) => {
    if (inFlight.has(threadId)) {
      throw new CommanderError({
        operation: "recommand",
        reason: "invalid-input",
        message: "This Commander is already being re-commanded.",
      });
    }
    inFlight.add(threadId);
    publish({ commanderId: threadId, status: "running", recordedAt: ports.now() });
    try {
      const thread = await ports.readThread(threadId);
      if (!thread) {
        throw new CommanderError({
          operation: "recommand",
          reason: "not-found",
          message: `Thread '${threadId}' was not found.`,
        });
      }
      if (!(await ports.isActive(threadId))) {
        throw new CommanderError({
          operation: "recommand",
          reason: "not-found",
          message: `Thread '${threadId}' is not an active Commander.`,
        });
      }

      const summary = (await ports.ask(threadId, buildRecommandSummaryPrompt())).trim();
      if (summary.length === 0) {
        throw new CommanderError({
          operation: "recommand",
          reason: "storage",
          message: "The Commander returned an empty summary.",
        });
      }

      // The new thread is created and given the handover before it takes over. If the
      // handover fails, the old Commander is still the active one.
      const newThreadId = ports.newId();
      await ports.createThread({
        threadId: newThreadId,
        projectId: thread.projectId,
        title: thread.title,
        modelSelection: thread.modelSelection,
        runtimeMode: thread.runtimeMode,
        branch: thread.branch,
        worktreePath: thread.worktreePath,
      });
      await ports.ask(newThreadId, buildHandoverText({ summary, messages: thread.messages }));

      // The old thread keeps accepting user messages until the hand-over commits, and the handover
      // text only has the messages from before the summary. Forward the rest now, before the commit,
      // so a failure here leaves the old Commander the active one. Each round reads again, which
      // picks up messages sent while the previous forward was running.
      let seen = thread.messages;
      for (let round = 0; round < RECOMMAND_CATCH_UP_ROUNDS; round += 1) {
        const latest = await ports.readThread(threadId);
        if (!latest) break;
        const missed = userMessagesAcceptedSince(seen, latest.messages);
        seen = latest.messages;
        if (missed.length === 0) break;
        await ports.ask(newThreadId, buildCatchUpText(missed));
      }

      await ports.handOver(threadId, newThreadId);
      try {
        await ports.moveTriggers(threadId, newThreadId);
      } catch (cause) {
        // The trigger file is written in one step, so a failed move changed nothing. Undo the
        // hand-over, so the old Commander stays the active one and the request can be retried.
        try {
          await ports.undoHandOver(threadId, newThreadId);
        } catch (undoCause) {
          throw new CommanderError({
            operation: "recommand",
            reason: "storage",
            message: `Trigger move failed and the hand-over could not be undone: ${
              undoCause instanceof Error ? undoCause.message : String(undoCause)
            }`,
          });
        }
        throw cause;
      }

      publish({ commanderId: threadId, status: "done", newThreadId, recordedAt: ports.now() });
      return { threadId, newThreadId };
    } catch (cause) {
      const error = asCommanderError(cause);
      publish({ commanderId: threadId, status: "failed", message: error.message, recordedAt: ports.now() });
      throw error;
    } finally {
      inFlight.delete(threadId);
    }
  };
}

let registeredHandler: ((threadId: string) => Promise<CommanderRecommandResult>) | null = null;

/** Register the handler at startup. Until then, re-command is refused. */
export function registerCommanderRecommand(
  handler: ((threadId: string) => Promise<CommanderRecommandResult>) | null,
): void {
  registeredHandler = handler;
}

/** Re-command one Commander thread. Rejects with a CommanderError on failure. */
export function commanderRecommand(threadId: string): Promise<CommanderRecommandResult> {
  if (!registeredHandler) {
    return Promise.reject(
      new CommanderError({
        operation: "recommand",
        reason: "storage",
        message: "Commander automation is not running.",
      }),
    );
  }
  return registeredHandler(threadId);
}
