/**
 * Trigger engine: connects orchestration events to the trigger runner.
 *
 * - Maps a finished assistant message, or a session that ended in error, to a
 *   ThreadFinishedEvent.
 * - Looks up whether the thread is a Commander background thread, so triggers
 *   that watch "any background thread" match.
 * - Exposes the lifecycle hooks the Commander store calls when a Commander is
 *   un-commanded (stop its triggers) or a background thread is deleted.
 *
 * The output judge is injected. No judge is configured by default, and a
 * missing judge fails loudly: the runner records an errored escalation instead
 * of silently passing or dropping the result.
 *
 * @module commander/triggerEngine
 */
import type { OrchestrationEvent } from "@sparky/contracts";

import type { BackgroundRunner } from "./backgroundRunner.ts";
import type { CommanderLifecycleHooks } from "./commanderStore.ts";
import type { TriggerStore } from "./triggerStore.ts";
import {
  makeTriggerRunner,
  type ThreadFinishedEvent,
  type TriggerActivityEntry,
} from "./triggerRunner.ts";

/** How many message ids to remember for de-duplication. */
const SEEN_MESSAGE_LIMIT = 500;

export type OutputJudge = (input: {
  readonly commanderId: string;
  readonly goal: string;
  readonly output: string;
}) => Promise<{ readonly matchesGoal: boolean }>;

export interface TriggerEngineDeps {
  readonly store: TriggerStore;
  readonly background: BackgroundRunner;
  /** Judge that compares a finished output with the user's goal. Throws when unavailable. */
  readonly judgeOutput: OutputJudge;
  /** Appends a row to the Commander's activity log. */
  readonly appendActivity: (entry: TriggerActivityEntry) => Promise<unknown>;
  /** Sends a trigger outcome to the Commander's inbox (spec section 3a). */
  readonly reportToInbox: (input: { readonly commanderId: string; readonly message: string }) => Promise<void>;
  /** Shows a result in the Commander's chat. */
  readonly showInChat: (input: {
    readonly commanderId: string;
    readonly threadId: string;
    readonly triggerName: string;
    readonly resolution: "matched" | "failed" | "errored";
    readonly output: string;
  }) => Promise<void>;
  readonly now: () => string;
}

export interface TriggerEngine {
  /** Feed one orchestration event. Non-matching events are ignored. */
  readonly handleOrchestrationEvent: (event: OrchestrationEvent) => Promise<void>;
  readonly hooks: CommanderLifecycleHooks;
}

/**
 * Map an orchestration event to a finished-thread event, or null when the event
 * does not mean the thread finished. Pure, so it is easy to test.
 */
export function finishedEventFromOrchestration(
  event: OrchestrationEvent,
): { readonly messageId: string | null; readonly event: Omit<ThreadFinishedEvent, "commanderId"> } | null {
  if (event.type === "thread.message-sent") {
    const payload = event.payload;
    if (payload.role !== "assistant" || payload.streaming) return null;
    return {
      messageId: payload.messageId,
      event: { threadId: payload.threadId, output: payload.text, errored: false },
    };
  }
  if (event.type === "thread.session-set" && event.payload.session.status === "error") {
    const session = event.payload.session;
    return {
      messageId: null,
      event: {
        threadId: session.threadId,
        output: session.lastError ?? "The thread ended with an error.",
        errored: true,
      },
    };
  }
  return null;
}

export function makeTriggerEngine(deps: TriggerEngineDeps): TriggerEngine {
  const seenMessages: string[] = [];
  const seenSet = new Set<string>();

  const rememberMessage = (messageId: string): boolean => {
    if (seenSet.has(messageId)) return false;
    seenSet.add(messageId);
    seenMessages.push(messageId);
    if (seenMessages.length > SEEN_MESSAGE_LIMIT) {
      const dropped = seenMessages.shift();
      if (dropped !== undefined) seenSet.delete(dropped);
    }
    return true;
  };

  const runner = makeTriggerRunner({
    findTriggers: async (event) => {
      const all = await deps.store.listAll();
      return all.filter(
        (t) =>
          t.enabled &&
          (t.threadId === event.threadId ||
            (t.threadId === null && event.commanderId !== null && event.commanderId === t.commanderId)),
      );
    },
    judgeOutput: deps.judgeOutput,
    // A re-command can move the trigger while it is judged. Its outcome goes to the new owner.
    currentCommanderId: async (trigger) =>
      (await deps.store.listAll()).find((t) => t.id === trigger.id)?.commanderId ?? trigger.commanderId,
    sendFollowUp: async ({ threadId, goal, attempt }) => {
      await deps.background.sendFollowUp({
        threadId,
        text: `Your last result did not meet what the user asked for: ${goal}\nThis is follow-up ${attempt}. Please fix it and report the result again.`,
      });
    },
    appendActivity: async (entry) => {
      await deps.appendActivity(entry);
    },
    reportToInbox: deps.reportToInbox,
    showInChat: deps.showInChat,
    now: deps.now,
  });

  const handleOrchestrationEvent = async (event: OrchestrationEvent): Promise<void> => {
    const finished = finishedEventFromOrchestration(event);
    if (!finished) return;
    if (finished.messageId !== null && !rememberMessage(finished.messageId)) return;

    const commanderId = await deps.store.backgroundOwner(finished.event.threadId);
    await runner.handleThreadFinished({ ...finished.event, commanderId });
  };

  const hooks: CommanderLifecycleHooks = {
    stopAutomation: async (commanderId) => {
      await deps.store.disableAllFor(commanderId);
    },
    deleteBackgroundThread: (threadId) => deps.background.deleteBackgroundThread(threadId),
  };

  return { handleOrchestrationEvent, hooks };
}
