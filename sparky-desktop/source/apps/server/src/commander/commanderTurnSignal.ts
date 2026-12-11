/**
 * Turn lifecycle for Commander threads, read from the session the provider reports.
 *
 * A completed assistant message does not end a turn. A provider can finish a
 * preamble ("Let me inspect the agents"), run a tool, and only then write the
 * reply. The turn ends when the session stops running with no active turn id:
 * the same signal finishedTag.ts and the projection pipeline use. The turn starts
 * when the session reports running with an active turn id.
 *
 * Both the reply capture and the inbox consume this mapping, so they settle on
 * the same moment.
 *
 * @module commander/commanderTurnSignal
 */
import type { OrchestrationEvent } from "@sparky/contracts";

export type CommanderTurnSignal =
  /** The session started running a turn. */
  | { readonly kind: "running" }
  /** The session has no active turn and is not running. The turn is over. */
  | { readonly kind: "ended" }
  /** The session failed or stopped before the turn finished. */
  | { readonly kind: "errored"; readonly reason: string };

/** Session states that mean a turn is starting or in progress, so the turn has not ended. */
const IN_PROGRESS_STATES: ReadonlySet<string> = new Set(["starting", "running"]);

/**
 * Map a session update to a turn signal for its thread, or null when the event says
 * nothing about the turn lifecycle. Pure, so it is easy to test.
 */
export function turnSignalFromOrchestration(
  event: OrchestrationEvent,
): { readonly threadId: string; readonly signal: CommanderTurnSignal } | null {
  if (event.type !== "thread.session-set") return null;
  const { session } = event.payload;
  const threadId = session.threadId;
  if (session.status === "error") {
    return {
      threadId,
      signal: { kind: "errored", reason: session.lastError ?? "The thread ended with an error." },
    };
  }
  if (session.status === "stopped") {
    return {
      threadId,
      signal: { kind: "errored", reason: session.lastError ?? "The thread stopped before it replied." },
    };
  }
  if (session.activeTurnId !== null) {
    return session.status === "running" ? { threadId, signal: { kind: "running" } } : null;
  }
  if (IN_PROGRESS_STATES.has(session.status)) return null;
  // An interrupted turn is cancelled, not finished: it must not hand over an empty reply.
  if (session.status === "interrupted") {
    return {
      threadId,
      signal: { kind: "errored", reason: session.lastError ?? "The turn was interrupted before it replied." },
    };
  }
  return { threadId, signal: { kind: "ended" } };
}
