/**
 * "Finished" tag for Commander background threads.
 *
 * When a background thread finishes a turn, its Commander's hidden inbox gets an
 * entry, "Thread <id> finished", even if the agent never messaged back. If the
 * agent already queued a message to that Commander during the turn, the tag is
 * skipped so the Commander does not get the same report twice.
 *
 * A turn opens when a session becomes `running` with an active turn id. It closes
 * on the next session update that has no active turn and is not running. Only
 * threads with a Commander owner are tracked, so the Commander's own turns never
 * produce a tag.
 *
 * @module commander/finishedTag
 */
import type { OrchestrationEvent } from "@sparky/contracts";

export interface FinishedTagPorts {
  /** The Commander that owns this thread as a background thread, or null. */
  readonly ownerOf: (threadId: string) => Promise<string | null>;
  /** Queues one entry in the Commander's hidden inbox. */
  readonly enqueue: (input: {
    readonly commanderId: string;
    readonly threadId: string;
    readonly text: string;
  }) => Promise<void>;
  /** True once when the thread queued a message to this Commander, and clears that record. */
  readonly takeQueuedMessage: (threadId: string, commanderId: string) => boolean;
  /** Clears the thread's queued-message record when a new turn starts. */
  readonly forgetQueuedMessages: (threadId: string) => void;
  /** Receives a failure, so one bad event does not stop the event stream. */
  readonly onError: (cause: unknown) => void;
}

export function finishedTagText(threadId: string): string {
  return `Thread ${threadId} finished`;
}

export interface FinishedTagReporter {
  readonly handleOrchestrationEvent: (event: OrchestrationEvent) => Promise<void>;
}

export function makeFinishedTagReporter(ports: FinishedTagPorts): FinishedTagReporter {
  // Background thread id -> the turn it is running.
  const runningTurns = new Map<string, string>();

  return {
    handleOrchestrationEvent: async (event) => {
      if (event.type !== "thread.session-set") return;
      const { session } = event.payload;
      const threadId = String(session.threadId);
      try {
        if (session.activeTurnId !== null) {
          if (session.status !== "running") return;
          const turnId = String(session.activeTurnId);
          if (runningTurns.get(threadId) === turnId) return;
          if ((await ports.ownerOf(threadId)) === null) return;
          runningTurns.set(threadId, turnId);
          ports.forgetQueuedMessages(threadId);
          return;
        }

        // No active turn. A session that is still starting or running has not finished a turn.
        if (session.status === "running" || session.status === "starting") return;
        if (!runningTurns.has(threadId)) return;
        runningTurns.delete(threadId);

        const commanderId = await ports.ownerOf(threadId);
        if (commanderId === null) return;
        if (ports.takeQueuedMessage(threadId, commanderId)) return;
        await ports.enqueue({ commanderId, threadId, text: finishedTagText(threadId) });
      } catch (cause) {
        ports.onError(cause);
      }
    },
  };
}
