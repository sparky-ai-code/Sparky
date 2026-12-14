/**
 * Trigger runner: reacts to a finished thread, checks its output against the
 * user's goal, and applies the silent-retry, escalation, display, and logging
 * rules (spec sections 7 and 9).
 *
 * The runner depends only on ports, so the storage, the Commander's judgment,
 * the thread follow-up path, and the chat/activity sinks can each be swapped
 * out in tests or wired to the real services later.
 *
 * @module commander/triggerRunner
 */
import type { JudgeVerdict } from "./outputJudge.ts";
import { judgmentNote, verificationNote, type TriggerEvidence } from "./verification/audit.ts";
import {
  decideAfterFinish,
  resolutionFor,
  shouldShowInChat,
  type TriggerDecision,
  type TriggerDisplayMode,
  type TriggerResolution,
} from "./triggerPolicy.ts";

/** A Commander trigger: when the watched thread finishes, check its output against `goal`. */
export interface Trigger {
  readonly id: string;
  /** The Commander that owns this trigger. */
  readonly commanderId: string;
  /** Short human label, shown in the activity log. */
  readonly name: string;
  /** What the user asked for. The output is checked against this. */
  readonly goal: string;
  /** Thread this trigger watches. `null` means any background thread the Commander started. */
  readonly threadId: string | null;
  readonly displayMode: TriggerDisplayMode;
  readonly enabled: boolean;
}

/** One finished thread event delivered to the runner. */
export interface ThreadFinishedEvent {
  readonly threadId: string;
  /** Final assistant output of the turn that just ended. */
  readonly output: string;
  /** True when the thread ended with an error instead of a normal finish. */
  readonly errored: boolean;
  /** Set when the thread was started by a Commander background run. */
  readonly commanderId: string | null;
  /** Trusted host observations, never inferred from the assistant's message. */
  readonly evidence?: readonly TriggerEvidence[];
}

/** An activity-log row (spec section 9). */
export interface TriggerActivityEntry {
  readonly commanderId: string;
  readonly triggerId: string;
  readonly triggerName: string;
  readonly threadId: string;
  readonly finishedAt: string;
  readonly resolution: TriggerResolution;
  readonly silentRetries: number;
  readonly escalated: boolean;
  readonly shownInChat: boolean;
  readonly verificationNote?: string;
}

/** Ports the runner needs. Each one is implemented elsewhere. */
export interface TriggerRunnerPorts {
  /** Enabled triggers that watch this thread (explicit thread id, or background wildcard). */
  readonly findTriggers: (event: ThreadFinishedEvent) => Promise<ReadonlyArray<Trigger>>;
  /** The judge runs on the model of the Commander that owns the trigger. */
  readonly judgeOutput: (input: {
    readonly commanderId: string;
    readonly goal: string;
    readonly output: string;
  }) => Promise<JudgeVerdict>;
  /** Sends a silent follow-up to the thread so it works on the goal again. */
  readonly sendFollowUp: (input: {
    readonly threadId: string;
    readonly goal: string;
    readonly attempt: number;
  }) => Promise<void>;
  /** Appends a row to the activity log. */
  readonly appendActivity: (entry: TriggerActivityEntry) => Promise<void>;
  /**
   * Sends a trigger outcome to the Commander's inbox (spec section 3a). Every
   * terminal outcome goes here, so the Commander can handle it in FIFO order.
   */
  readonly reportToInbox: (input: {
    readonly commanderId: string;
    readonly message: string;
  }) => Promise<void>;
  /** Shows a result in the user's chat. */
  readonly showInChat: (input: {
    readonly commanderId: string;
    readonly threadId: string;
    readonly triggerName: string;
    readonly resolution: TriggerResolution;
    readonly output: string;
  }) => Promise<void>;
  /**
   * The Commander that owns the trigger now. Read when the outcome is delivered, because a
   * re-command can move the trigger while it is being judged. Defaults to the trigger's own owner.
   */
  readonly currentCommanderId?: (trigger: Trigger) => Promise<string>;
  /** Current time as an ISO-8601 string. */
  readonly now: () => string;
}

/**
 * Per-thread retry state. Keyed by `${triggerId}:${threadId}` so a follow-up
 * that finishes later still knows how many silent retries were already used.
 */
interface RetryState {
  retriesUsed: number;
}

export interface TriggerRunner {
  /** Handle one finished thread. Runs every matching trigger. Never throws for trigger-level failures. */
  readonly handleThreadFinished: (event: ThreadFinishedEvent) => Promise<void>;
}

class JudgeFailure extends Error {}

export function makeTriggerRunner(ports: TriggerRunnerPorts): TriggerRunner {
  const retryState = new Map<string, RetryState>();

  const runOne = async (trigger: Trigger, event: ThreadFinishedEvent): Promise<void> => {
    const key = `${trigger.id}:${event.threadId}`;
    const state = retryState.get(key) ?? { retriesUsed: 0 };

    // An errored thread skips the judge: there is nothing to compare.
    let verdict: JudgeVerdict | undefined;
    if (!event.errored) {
      try {
        verdict = await ports.judgeOutput({
          commanderId: trigger.commanderId,
          goal: trigger.goal,
          output: event.output,
        });
      } catch (cause) {
        throw new JudgeFailure(describeFailure(cause));
      }
    }

    const decision: TriggerDecision = decideAfterFinish({
      threadErrored: event.errored,
      matchesGoal: verdict?.matchesGoal ?? false,
      retriesUsed: state.retriesUsed,
    });

    if (decision.kind === "retry") {
      state.retriesUsed = decision.attempt;
      retryState.set(key, state);
      // Silent: no chat message, no activity row until the retry resolves.
      await ports.sendFollowUp({
        threadId: event.threadId,
        goal: trigger.goal,
        attempt: decision.attempt,
      });
      return;
    }

    // Terminal outcome: record, then decide what the user sees. A re-command can move the trigger
    // at any point, so the owner is read right before each delivery, not once.
    retryState.delete(key);
    const ownerNow = async (): Promise<string> =>
      ports.currentCommanderId ? ports.currentCommanderId(trigger) : trigger.commanderId;
    const resolution = resolutionFor(decision);
    const shownInChat = shouldShowInChat(trigger.displayMode, resolution);
    const note = [
      judgmentNote(event.output.length, verdict ?? "worker-error"),
      ...(!event.errored || event.evidence?.length
        ? [verificationNote(event.evidence, event.threadId, trigger.id)]
        : []),
    ].join(" ");
    await ports.appendActivity({
      commanderId: await ownerNow(),
      triggerId: trigger.id,
      triggerName: trigger.name,
      threadId: event.threadId,
      finishedAt: ports.now(),
      resolution,
      silentRetries: state.retriesUsed,
      escalated: decision.kind === "escalate",
      shownInChat,
      verificationNote: note,
    });
    await ports.reportToInbox({
      commanderId: await ownerNow(),
      message: describeOutcome({
        triggerName: trigger.name,
        threadId: event.threadId,
        resolution,
        silentRetries: state.retriesUsed,
        verificationNote: note,
        output: event.output,
      }),
    });
    if (shownInChat) {
      await ports.showInChat({
        commanderId: await ownerNow(),
        threadId: event.threadId,
        triggerName: trigger.name,
        resolution,
        output: event.output,
      });
    }
  };

  return {
    handleThreadFinished: async (event) => {
      const triggers = await ports.findTriggers(event);
      for (const trigger of triggers) {
        if (!trigger.enabled) continue;
        // Isolate failures so one broken trigger cannot block the others.
        try {
          await runOne(trigger, event);
        } catch (cause) {
          const fallback: TriggerActivityEntry = {
            commanderId: trigger.commanderId,
            triggerId: trigger.id,
            triggerName: trigger.name,
            threadId: event.threadId,
            finishedAt: ports.now(),
            resolution: "errored",
            silentRetries: retryState.get(`${trigger.id}:${event.threadId}`)?.retriesUsed ?? 0,
            escalated: true,
            shownInChat: true,
            verificationNote: judgmentNote(
              event.output.length,
              cause instanceof JudgeFailure ? "judge-error" : "delivery-error",
            ),
          };
          retryState.delete(`${trigger.id}:${event.threadId}`);
          await ports.appendActivity(fallback).catch(() => undefined);
          await ports
            .showInChat({
              commanderId: trigger.commanderId,
              threadId: event.threadId,
              triggerName: trigger.name,
              resolution: "errored",
              output: describeFailure(cause),
            })
            .catch(() => undefined);
        }
      }
    },
  };
}

const MAX_REPORT_OUTPUT_CHARS = 2_000;

/** Inbox text for one terminal outcome. The output is capped so one report cannot flood the Commander. */
export function describeOutcome(input: {
  readonly triggerName: string;
  readonly threadId: string;
  readonly resolution: TriggerResolution;
  readonly silentRetries: number;
  readonly output: string;
  readonly verificationNote?: string;
}): string {
  const output =
    input.output.length > MAX_REPORT_OUTPUT_CHARS
      ? `${input.output.slice(0, MAX_REPORT_OUTPUT_CHARS)}... (truncated)`
      : input.output;
  const retries = `${input.silentRetries} silent ${input.silentRetries === 1 ? "retry" : "retries"}`;
  return [
    `Trigger "${input.triggerName}" finished on thread ${input.threadId}: ${input.resolution} after ${retries}.`,
    ...(input.verificationNote ? [input.verificationNote] : []),
    output,
  ].join("\n");
}

function describeFailure(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
