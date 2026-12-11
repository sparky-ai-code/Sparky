/**
 * Status watch for a Commander's background agents.
 *
 * Whenever a Commander starts or messages one of its background threads, the
 * thread is watched until it reaches an outcome, without the user asking:
 * - finished: the agent replied and its session went idle, so the turn is over,
 * - blocked: the agent asked for approval or for user input,
 * - failed: the session errored or stopped, the status could not be read after
 *   retries, or it was still running after MAX_STATUS_CHECKS scheduled checks.
 *
 * An assistant reply alone does not finish a turn. An agent can stream a reply,
 * then ask for approval, so the turn ends only when the session goes idle
 * (`turn.completed` settles it). Approval and answer requests block the watch,
 * and the matching resolution resumes it.
 *
 * Events report finished, blocked and failed right away. Between events, a
 * status check runs every STATUS_CHECK_INTERVAL_MS. It reads the session status
 * and either reports an outcome or schedules the next check. A blocked agent is
 * not polled, because it waits for the user.
 *
 * Reports are delivered separately from polling. A failed post is retried, and
 * it survives a restart of the watch. Un-commanding a Commander cancels its
 * watches and pending posts through `cancelOwner`.
 *
 * The outcome is posted to the Commander's chat by the caller. Timers, the
 * owner lookup and the thread read are injected, as in memorySchedule.ts.
 *
 * @module commander/agentStatusWatch
 */
import type { OrchestrationEvent } from "@sparky/contracts";

import type { TimerPort } from "./memorySchedule.ts";

/** Time between scheduled status checks while an agent runs. */
export const STATUS_CHECK_INTERVAL_MS = 5 * 60 * 1000;
/** Checks before a still-running agent is reported as failed (12 x 5 min = 1 hour). */
export const MAX_STATUS_CHECKS = 12;
/** Retries after a status read rejects, before the watch gives up and reports failure. */
export const MAX_READ_RETRIES = 3;
/** Delay before retrying a status read that rejected. */
export const READ_RETRY_DELAY_MS = 30 * 1000;
/** Attempts to post one outcome to the Commander's chat before it is dropped. */
export const MAX_DELIVERY_ATTEMPTS = 5;
/** Delay before retrying a report that failed to post. */
export const DELIVERY_RETRY_DELAY_MS = 30 * 1000;

export type AgentOutcome =
  | { readonly kind: "finished"; readonly output: string }
  | { readonly kind: "blocked"; readonly reason: string }
  | { readonly kind: "failed"; readonly reason: string };

/** The parts of an agent's session the status check reads. */
export interface AgentSnapshot {
  /** `OrchestrationSessionStatus` of the agent's session, or null when it has none. */
  readonly sessionStatus: string | null;
  readonly lastError: string | null;
}

/** Session states that mean the agent will not finish on its own. */
const STOPPED_STATES: ReadonlySet<string> = new Set(["error", "stopped", "interrupted"]);
/** Session states that mean the agent is waiting for its next prompt, with no turn running. */
const IDLE_STATES: ReadonlySet<string> = new Set(["ready", "idle"]);

/**
 * What one status check concludes. Null means keep watching.
 * Pure, so the rules are easy to test.
 */
export function outcomeFromSnapshot(snapshot: AgentSnapshot, checks: number): AgentOutcome | null {
  if (snapshot.sessionStatus !== null && STOPPED_STATES.has(snapshot.sessionStatus)) {
    return {
      kind: "failed",
      reason: snapshot.lastError ?? `The agent stopped before it finished (${snapshot.sessionStatus}).`,
    };
  }
  if (checks >= MAX_STATUS_CHECKS) {
    const minutes = (MAX_STATUS_CHECKS * STATUS_CHECK_INTERVAL_MS) / 60_000;
    return { kind: "failed", reason: `It was still running after ${minutes} minutes, so the watch stopped.` };
  }
  return null;
}

export type WatchSignal =
  | { readonly kind: "start" }
  /** One streamed chunk of an assistant message. Chunks are joined in order by message id. */
  | { readonly kind: "delta"; readonly messageId: string; readonly text: string }
  /**
   * A completed assistant message. It ends the turn only once the session goes idle.
   * The text is empty when the streamed chunks carry the answer, so they are used instead.
   */
  | { readonly kind: "reply"; readonly messageId: string; readonly text: string }
  /** The session settled with no active turn. */
  | { readonly kind: "idle" }
  /** An approval or answer was resolved, so a blocked agent runs again. */
  | { readonly kind: "resume" }
  | { readonly kind: "outcome"; readonly outcome: AgentOutcome };

/**
 * Map one orchestration event to a watch signal for its thread, or null when the
 * event does not change the watch. Pure.
 *
 * A user-role message to a background thread means the Commander started or
 * messaged that agent. Background threads are never messaged by a person, so the
 * role alone identifies the Commander's message.
 */
export function watchSignalFromEvent(
  event: OrchestrationEvent,
): { readonly threadId: string; readonly signal: WatchSignal } | null {
  switch (event.type) {
    case "thread.message-sent": {
      const payload = event.payload;
      if (payload.role === "user") {
        return { threadId: payload.threadId, signal: { kind: "start" } };
      }
      if (payload.role === "assistant") {
        const signal: WatchSignal = payload.streaming
          ? { kind: "delta", messageId: payload.messageId, text: payload.text }
          : { kind: "reply", messageId: payload.messageId, text: payload.text };
        return { threadId: payload.threadId, signal };
      }
      return null;
    }
    case "thread.session-set": {
      const session = event.payload.session;
      if (STOPPED_STATES.has(session.status)) {
        const reason = session.lastError ?? `The agent stopped before it finished (${session.status}).`;
        return {
          threadId: event.payload.threadId,
          signal: { kind: "outcome", outcome: { kind: "failed", reason } },
        };
      }
      if (IDLE_STATES.has(session.status) && session.activeTurnId === null) {
        return { threadId: event.payload.threadId, signal: { kind: "idle" } };
      }
      return null;
    }
    case "thread.activity-appended": {
      const activity = event.payload.activity;
      if (activity.kind === "approval.requested") {
        return {
          threadId: event.payload.threadId,
          signal: { kind: "outcome", outcome: { kind: "blocked", reason: "It is waiting for your approval." } },
        };
      }
      if (activity.kind === "user-input.requested") {
        return {
          threadId: event.payload.threadId,
          signal: { kind: "outcome", outcome: { kind: "blocked", reason: "It is waiting for your answer." } },
        };
      }
      if (activity.kind === "approval.resolved" || activity.kind === "user-input.resolved") {
        return { threadId: event.payload.threadId, signal: { kind: "resume" } };
      }
      return null;
    }
    default:
      return null;
  }
}

export interface AgentStatusWatchDeps {
  /** The Commander that owns a background thread, or null for any other thread. May be inactive. */
  readonly ownerOf: (threadId: string) => Promise<string | null>;
  /**
   * Whether a new watch may be started for this owner, checked after the owner moves are followed.
   * Defaults to true. The composition root admits a commanded owner, or one being handed over.
   */
  readonly isWatchable?: (commanderId: string) => Promise<boolean>;
  /** Reads the agent's session now. Null when the thread no longer exists. */
  readonly readAgent: (threadId: string) => Promise<AgentSnapshot | null>;
  /** Posts one outcome to the owner's chat. */
  readonly report: (input: {
    readonly commanderId: string;
    readonly threadId: string;
    readonly outcome: AgentOutcome;
  }) => Promise<void>;
  readonly timers: TimerPort;
  readonly onError?: (cause: unknown) => void;
}

type AgentReport = Parameters<AgentStatusWatchDeps["report"]>[0];

interface Timed {
  timer: unknown;
}

interface Watch extends Timed {
  /** Reassigned in place when a re-command hands the thread to a new Commander. */
  commanderId: string;
  /** Completed status reads. Retries after a rejected read are not counted. */
  checks: number;
  blocked: boolean;
  /** The agent's latest completed reply in the current turn, or null. */
  reply: string | null;
  /** Streamed text of assistant messages still in progress, keyed by message id. */
  streams: Map<string, string>;
  readFailures: number;
}

/** One outcome waiting to be posted. Kept apart from polling, so a restart cannot drop it. */
interface Delivery extends Timed {
  /** The commanderId inside is reassigned when the thread is handed over. */
  report: AgentReport;
  attempts: number;
}

function newWatch(
  commanderId: string,
  reply: string | null = null,
  streams: Map<string, string> = new Map(),
): Watch {
  return { commanderId, checks: 0, timer: undefined, blocked: false, reply, streams, readFailures: 0 };
}

/** A reply followed by an idle session is the agent's finished turn. Null otherwise. */
function finishedFromSnapshot(snapshot: AgentSnapshot, watch: Watch): AgentOutcome | null {
  if (watch.reply === null || snapshot.sessionStatus === null || !IDLE_STATES.has(snapshot.sessionStatus)) {
    return null;
  }
  return { kind: "finished", output: watch.reply };
}

export interface AgentStatusWatch {
  /** Feed one orchestration event. Non-matching events are ignored. */
  readonly handleOrchestrationEvent: (event: OrchestrationEvent) => Promise<void>;
  /** Whether a thread is currently being watched. */
  readonly isWatching: (threadId: string) => boolean;
  /**
   * Stops every watch and pending post owned by a Commander. Reads and posts already
   * in flight are dropped when they return, so nothing reaches the Commander's chat.
   */
  readonly cancelOwner: (commanderId: string) => void;
  /**
   * Hands every watch and pending post of one Commander to another, in place. Used by
   * re-command, so a running agent keeps reporting after the hand-over.
   */
  readonly moveOwner: (fromCommanderId: string, toCommanderId: string) => void;
  /**
   * Starts a hand-over of one Commander's watches. Reports for that Commander are held, not
   * posted, until endTransfer, so none reaches a Commander that may not keep the watches.
   */
  readonly beginTransfer: (fromCommanderId: string) => void;
  /**
   * Ends a hand-over started by beginTransfer. With a target, the watches move to it and the
   * held reports go to it. With null (rolled back), everything stays with the old Commander.
   */
  readonly endTransfer: (fromCommanderId: string, toCommanderId: string | null) => void;
  /** Whether a hand-over of this Commander's watches is in progress. */
  readonly isHandingOver: (commanderId: string) => boolean;
}

export function createAgentStatusWatch(deps: AgentStatusWatchDeps): AgentStatusWatch {
  const watches = new Map<string, Watch>();
  const deliveries = new Set<Delivery>();
  // Commanders whose watches are being handed over, and the reports held for them.
  const heldCommanders = new Set<string>();
  const heldDeliveries = new Set<Delivery>();
  // Owner moves in commit order. A watch admission that read its owner before a move replays it.
  const moves: Array<{ readonly from: string; readonly to: string }> = [];

  const clearTimer = (state: Timed) => {
    if (state.timer !== undefined) {
      deps.timers.clear(state.timer);
      state.timer = undefined;
    }
  };

  const schedule = (threadId: string, watch: Watch, delayMs: number) => {
    clearTimer(watch);
    watch.timer = deps.timers.set(() => {
      watch.timer = undefined;
      void check(threadId, watch).catch((cause: unknown) => onReadFailure(threadId, watch, cause));
    }, delayMs);
  };

  const deliver = async (delivery: Delivery): Promise<void> => {
    deliveries.add(delivery);
    if (heldCommanders.has(delivery.report.commanderId)) {
      heldDeliveries.add(delivery);
      return;
    }
    try {
      await deps.report(delivery.report);
    } catch (cause: unknown) {
      // Cancelled while the post was in flight, so it must not be retried.
      if (!deliveries.has(delivery)) return;
      delivery.attempts += 1;
      if (delivery.attempts >= MAX_DELIVERY_ATTEMPTS) {
        deliveries.delete(delivery);
        deps.onError?.(cause);
        return;
      }
      delivery.timer = deps.timers.set(() => {
        delivery.timer = undefined;
        void deliver(delivery);
      }, DELIVERY_RETRY_DELAY_MS);
      return;
    }
    deliveries.delete(delivery);
  };

  const onReadFailure = (threadId: string, watch: Watch, cause: unknown) => {
    deps.onError?.(cause);
    // Only the current, unblocked watch retries. A replaced or blocked watch has nothing to resume.
    if (watches.get(threadId) !== watch || watch.blocked) return;
    watch.readFailures += 1;
    if (watch.readFailures <= MAX_READ_RETRIES) {
      schedule(threadId, watch, READ_RETRY_DELAY_MS);
      return;
    }
    // Without this report the watch would stall silently.
    watches.delete(threadId);
    void deliver({
      report: {
        commanderId: watch.commanderId,
        threadId,
        outcome: { kind: "failed", reason: "Could not read the agent's status, so the watch stopped." },
      },
      attempts: 0,
      timer: undefined,
    });
  };

  const check = async (threadId: string, watch: Watch) => {
    if (watches.get(threadId) !== watch) return;
    const snapshot = await deps.readAgent(threadId);
    // The watch may have ended, restarted, or blocked while the read was in flight.
    if (watches.get(threadId) !== watch || watch.blocked) return;
    if (snapshot === null) {
      watches.delete(threadId);
      return;
    }
    watch.readFailures = 0;
    // Only completed reads count toward MAX_STATUS_CHECKS. Read retries are bounded
    // separately by MAX_READ_RETRIES, so they cannot shorten the one-hour budget.
    watch.checks += 1;
    const outcome = finishedFromSnapshot(snapshot, watch) ?? outcomeFromSnapshot(snapshot, watch.checks);
    if (outcome === null) {
      schedule(threadId, watch, STATUS_CHECK_INTERVAL_MS);
      return;
    }
    watches.delete(threadId);
    await deliver({ report: { commanderId: watch.commanderId, threadId, outcome }, attempts: 0, timer: undefined });
  };

  /** Installs a watch object. A new object makes reads started against the old one stale. */
  const install = (threadId: string, watch: Watch, previous?: Watch) => {
    if (previous) clearTimer(previous);
    watches.set(threadId, watch);
    schedule(threadId, watch, STATUS_CHECK_INTERVAL_MS);
  };

  const onStart = async (threadId: string) => {
    const existing = watches.get(threadId);
    if (existing) {
      install(threadId, newWatch(existing.commanderId), existing);
      return;
    }
    const movesBefore = moves.length;
    const ownerRead = await deps.ownerOf(threadId);
    if (ownerRead === null) return;
    // A hand-over that committed during the lookup moved the owner after it was read. Follow it.
    // The owner is checked only after that, because a hand-over deactivates the old Commander
    // before its watches move, so the read owner may already be inactive.
    // A move that commits while the admission check is awaited changes the owner under it. The check
    // then runs again for the new owner, so a transient inactive read during a hand-over is not final.
    let commanderId: string;
    for (;;) {
      commanderId = followMoves(ownerRead, movesBefore);
      const movesAtCheck = moves.length;
      const admitted = deps.isWatchable ? await deps.isWatchable(commanderId) : true;
      if (moves.length === movesAtCheck) {
        if (!admitted) return;
        break;
      }
    }
    // Check again: another start may have arrived during the lookups.
    if (watches.has(threadId)) return;
    install(threadId, newWatch(commanderId));
  };

  /** Applies the owner moves committed since `fromIndex` to an owner read at that point. */
  const followMoves = (owner: string, fromIndex: number): string => {
    let current = owner;
    for (const move of moves.slice(fromIndex)) {
      if (move.from === current) current = move.to;
    }
    return current;
  };

  const onDelta = (threadId: string, messageId: string, text: string) => {
    const watch = watches.get(threadId);
    if (!watch) return;
    watch.streams.set(messageId, (watch.streams.get(messageId) ?? "") + text);
  };

  const onReply = (threadId: string, messageId: string, text: string) => {
    const watch = watches.get(threadId);
    if (!watch) return;
    // The completion marker can be empty when the answer was streamed. Use the chunks then.
    watch.reply = text.length > 0 ? text : (watch.streams.get(messageId) ?? "");
    watch.streams.delete(messageId);
  };

  const onIdle = async (threadId: string) => {
    const watch = watches.get(threadId);
    if (!watch || watch.blocked || watch.reply === null) return;
    clearTimer(watch);
    watches.delete(threadId);
    await deliver({
      report: { commanderId: watch.commanderId, threadId, outcome: { kind: "finished", output: watch.reply } },
      attempts: 0,
      timer: undefined,
    });
  };

  const onResume = (threadId: string) => {
    const watch = watches.get(threadId);
    if (!watch?.blocked) return;
    // Keeps the reply, which may belong to the turn that is still running.
    install(threadId, newWatch(watch.commanderId, watch.reply, watch.streams), watch);
  };

  const onOutcome = async (threadId: string, outcome: AgentOutcome) => {
    const watch = watches.get(threadId);
    if (!watch) return;
    clearTimer(watch);
    if (outcome.kind === "blocked") {
      // A blocked agent waits for the user, so it is not polled until it resumes.
      watch.blocked = true;
    } else {
      watches.delete(threadId);
    }
    await deliver({ report: { commanderId: watch.commanderId, threadId, outcome }, attempts: 0, timer: undefined });
  };

  const cancelOwner = (commanderId: string) => {
    for (const [threadId, watch] of watches) {
      if (watch.commanderId !== commanderId) continue;
      clearTimer(watch);
      watches.delete(threadId);
    }
    for (const delivery of deliveries) {
      if (delivery.report.commanderId !== commanderId) continue;
      clearTimer(delivery);
      deliveries.delete(delivery);
      // A report held for a hand-over is dropped too, so it is not kept (or released) after cancel.
      heldDeliveries.delete(delivery);
    }
  };

  const moveOwner = (fromCommanderId: string, toCommanderId: string) => {
    moves.push({ from: fromCommanderId, to: toCommanderId });
    for (const watch of watches.values()) {
      if (watch.commanderId === fromCommanderId) watch.commanderId = toCommanderId;
    }
    for (const delivery of deliveries) {
      if (delivery.report.commanderId === fromCommanderId) {
        delivery.report = { ...delivery.report, commanderId: toCommanderId };
      }
    }
  };

  const releaseHeld = (commanderId: string) => {
    for (const delivery of [...heldDeliveries]) {
      if (delivery.report.commanderId !== commanderId) continue;
      heldDeliveries.delete(delivery);
      // A report cancelled while held (un-command) is no longer tracked, so it must not be posted.
      if (deliveries.has(delivery)) void deliver(delivery);
    }
  };

  return {
    moveOwner,
    isHandingOver: (commanderId) => heldCommanders.has(commanderId),
    beginTransfer: (fromCommanderId) => {
      heldCommanders.add(fromCommanderId);
    },
    endTransfer: (fromCommanderId, toCommanderId) => {
      heldCommanders.delete(fromCommanderId);
      if (toCommanderId === null) {
        releaseHeld(fromCommanderId);
        return;
      }
      moveOwner(fromCommanderId, toCommanderId);
      releaseHeld(toCommanderId);
    },
    handleOrchestrationEvent: async (event) => {
      const matched = watchSignalFromEvent(event);
      if (matched === null) return;
      const { threadId, signal } = matched;
      switch (signal.kind) {
        case "start":
          await onStart(threadId);
          return;
        case "delta":
          onDelta(threadId, signal.messageId, signal.text);
          return;
        case "reply":
          onReply(threadId, signal.messageId, signal.text);
          return;
        case "idle":
          await onIdle(threadId);
          return;
        case "resume":
          onResume(threadId);
          return;
        case "outcome":
          await onOutcome(threadId, signal.outcome);
          return;
      }
    },
    isWatching: (threadId) => watches.has(threadId),
    cancelOwner,
  };
}
