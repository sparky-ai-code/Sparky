/**
 * Pure decision rules for Commander triggers (spec sections 7 and 9).
 *
 * Nothing here touches the database, the provider, or the filesystem. The
 * runner (`triggerRunner.ts`) feeds events in and acts on the decisions that
 * come out, which keeps the retry and display rules easy to test on their own.
 *
 * @module commander/triggerPolicy
 */

/** Silent follow-ups sent to a thread before the result escalates to the user's chat. */
export const MAX_SILENT_RETRIES = 3;

/**
 * What the user sees for a trigger's results.
 * - `all`: every result shows in chat (matches and failures).
 * - `failures`: only failed results show in chat.
 * - `none`: nothing shows in chat, except errors.
 */
export type TriggerDisplayMode = "all" | "failures" | "none";

/** Why a result is considered a failure that escalates to chat. */
export type EscalationReason = "retries-exhausted" | "thread-error";

/**
 * Decision after one finished thread is checked against the user's goal.
 * - `record`: the output matches; log it, and show it only in `all` mode.
 * - `retry`: the output does not match; send a silent follow-up (attempt is 1-based).
 * - `escalate`: give up silently retrying; show a failure in chat (subject to display mode,
 *   except `thread-error`, which always shows).
 */
export type TriggerDecision =
  | { readonly kind: "record" }
  | { readonly kind: "retry"; readonly attempt: number }
  | { readonly kind: "escalate"; readonly reason: EscalationReason };

export interface DecideInput {
  /** True when the thread ended with an error rather than a normal finish. */
  readonly threadErrored: boolean;
  /** Result of the Commander's comparison of the output with the user's goal. Ignored when errored. */
  readonly matchesGoal: boolean;
  /** Silent follow-ups already sent for this trigger run. */
  readonly retriesUsed: number;
  /** Upper bound on silent follow-ups. Defaults to MAX_SILENT_RETRIES. */
  readonly maxRetries?: number;
}

/**
 * Decide what to do after a triggered thread finishes or errors.
 *
 * Errors escalate straight away with no retry. A matching output is recorded.
 * A mismatch triggers a silent retry until the budget runs out.
 */
export function decideAfterFinish(input: DecideInput): TriggerDecision {
  if (input.threadErrored) {
    return { kind: "escalate", reason: "thread-error" };
  }
  if (input.matchesGoal) {
    return { kind: "record" };
  }
  const maxRetries = input.maxRetries ?? MAX_SILENT_RETRIES;
  if (input.retriesUsed < maxRetries) {
    return { kind: "retry", attempt: input.retriesUsed + 1 };
  }
  return { kind: "escalate", reason: "retries-exhausted" };
}

/** How a trigger run ended, used for display and the activity log. */
export type TriggerResolution = "matched" | "failed" | "errored";

export function resolutionFor(decision: Extract<TriggerDecision, { kind: "record" | "escalate" }>): TriggerResolution {
  if (decision.kind === "record") return "matched";
  return decision.reason === "thread-error" ? "errored" : "failed";
}

/**
 * Whether a finished trigger run should appear in the user's chat.
 * Errors always show, whatever the display mode.
 */
export function shouldShowInChat(mode: TriggerDisplayMode, resolution: TriggerResolution): boolean {
  switch (resolution) {
    case "errored":
      return true;
    case "failed":
      return mode !== "none";
    case "matched":
      return mode === "all";
  }
}
