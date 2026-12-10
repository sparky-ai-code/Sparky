/**
 * Watches a Commander's background agents and wakes the Commander when it has
 * something to read in its hidden inbox.
 *
 * - `makeAgentStatusReporter` turns a background agent that fails or waits for
 *   approval or input into an inbox entry. A finished turn is handled by the
 *   finished tag reporter, which writes the same kind of entry.
 * - `makeCommanderWakeGate` starts a Commander turn that reads the inbox. It
 *   never starts one while the Commander is running. A request made during a
 *   running turn is queued, and it runs once the turn ends. Repeated requests
 *   collapse into one queued wake.
 *
 * @module commander/agentStatusWatch
 */
import type { OrchestrationEvent } from "@sparky/contracts";

/** Text of the Commander turn that a wake starts. The turn reads the inbox. */
export const INBOX_WAKE_TEXT =
  "New messages are waiting in your hidden inbox. Call sparky_inbox_check to read them, act on them, then continue your loop.";

export interface CommanderWakeGatePorts {
  /** Starts one Commander turn for a wake. Resolves when that turn is done. */
  readonly start: (commanderId: string) => Promise<void>;
  /** Receives a failed start or turn, so one bad wake does not stop later ones. */
  readonly onError?: (commanderId: string, cause: unknown) => void;
}

export interface CommanderWakeGate {
  /** Ask for the Commander to read its inbox. Starts now if idle, otherwise after the running turn. */
  readonly requestWake: (commanderId: string) => void;
  /** Feed every orchestration event so the gate knows when a Commander is running. */
  readonly observeEvent: (event: OrchestrationEvent) => void;
  /** True while the gate believes the thread has a turn running. */
  readonly isRunning: (threadId: string) => boolean;
}

/** Session statuses that mean a turn is in progress. */
function isBusyStatus(status: string): boolean {
  return status === "running" || status === "starting";
}

export function makeCommanderWakeGate(ports: CommanderWakeGatePorts): CommanderWakeGate {
  const running = new Set<string>();
  // Commanders whose wake turn has started and has not finished yet.
  const inFlight = new Set<string>();
  // Commanders that have one wake waiting. A Set keeps repeated requests to one wake.
  const wanted = new Set<string>();

  const drain = (commanderId: string): void => {
    if (!wanted.has(commanderId) || running.has(commanderId) || inFlight.has(commanderId)) return;
    wanted.delete(commanderId);
    inFlight.add(commanderId);
    void Promise.resolve()
      .then(() => ports.start(commanderId))
      .catch((cause: unknown) => ports.onError?.(commanderId, cause))
      .finally(() => {
        inFlight.delete(commanderId);
        drain(commanderId);
      });
  };

  return {
    requestWake: (commanderId) => {
      wanted.add(commanderId);
      drain(commanderId);
    },
    observeEvent: (event) => {
      if (event.type !== "thread.session-set") return;
      const threadId = String(event.payload.session.threadId);
      if (isBusyStatus(event.payload.session.status)) {
        running.add(threadId);
        return;
      }
      running.delete(threadId);
      drain(threadId);
    },
    isRunning: (threadId) => running.has(threadId),
  };
}

export interface AgentStatusReport {
  readonly commanderId: string;
  readonly threadId: string;
  readonly text: string;
}

export interface AgentStatusReporterPorts {
  /** The Commander that owns this thread as a background thread, or null. */
  readonly ownerOf: (threadId: string) => Promise<string | null>;
  /** Writes one entry to the Commander's hidden inbox. */
  readonly enqueue: (report: AgentStatusReport) => Promise<void>;
  readonly onError?: (cause: unknown) => void;
}

export interface AgentStatusReporter {
  readonly handleOrchestrationEvent: (event: OrchestrationEvent) => Promise<void>;
}

/**
 * Reports a background agent that fails or is blocked on approval or input.
 * Each transition is reported once: a failure when the session enters `error`,
 * a block when approval or input is requested, and cleared when it resolves or
 * the session runs again.
 */
export function makeAgentStatusReporter(ports: AgentStatusReporterPorts): AgentStatusReporter {
  const lastStatus = new Map<string, string>();
  const blocked = new Set<string>();

  return {
    handleOrchestrationEvent: async (event) => {
      try {
        if (event.type === "thread.session-set") {
          const { session } = event.payload;
          const threadId = String(session.threadId);
          const previous = lastStatus.get(threadId);
          lastStatus.set(threadId, session.status);
          if (isBusyStatus(session.status)) blocked.delete(threadId);
          if (session.status !== "error" || previous === "error") return;
          const commanderId = await ports.ownerOf(threadId);
          if (commanderId === null) return;
          await ports.enqueue({
            commanderId,
            threadId,
            text: `Thread ${threadId} failed: ${session.lastError ?? "The thread ended with an error."}`,
          });
          return;
        }
        if (event.type !== "thread.activity-appended") return;
        const threadId = String(event.payload.threadId);
        const kind = event.payload.activity.kind;
        if (kind === "approval.resolved" || kind === "user-input.resolved") {
          blocked.delete(threadId);
          return;
        }
        if (kind !== "approval.requested" && kind !== "user-input.requested") return;
        if (blocked.has(threadId)) return;
        blocked.add(threadId);
        const commanderId = await ports.ownerOf(threadId);
        if (commanderId === null) return;
        const reason = kind === "approval.requested" ? "approval" : "input";
        await ports.enqueue({
          commanderId,
          threadId,
          text: `Thread ${threadId} is blocked and waiting for ${reason}.`,
        });
      } catch (cause) {
        ports.onError?.(cause);
      }
    },
  };
}
