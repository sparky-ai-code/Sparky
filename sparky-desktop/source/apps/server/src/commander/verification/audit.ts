import { MAX_JUDGED_OUTPUT_CHARS, type JudgeVerdict } from "../outputJudge.ts";
import { assessRequirement, type RequirementEvidence } from "./requirements.ts";

export interface TriggerEvidence extends RequirementEvidence {
  readonly triggerId: string;
}

export const GOAL_RUBRIC = "Goal match v1";

/** Only fixed phrases reach the audit log. Never persist unreviewed model explanations or tool output here. */
export function judgmentNote(
  length: number,
  decision: JudgeVerdict | "worker-error" | "judge-error" | "delivery-error",
): string {
  if (decision === "worker-error")
    return "The background thread ended with an error. No evaluation ran.";
  if (decision === "judge-error")
    return GOAL_RUBRIC + ": evaluator error. No verdict on the worker.";
  if (decision === "delivery-error")
    return "Trigger processing error. Check delivery before retrying.";
  const text = decision.matchesGoal
    ? "summary matched"
    : decision.reason === "missing-result"
      ? "requested result missing"
      : decision.reason === "contradiction"
        ? "result contradicts the request"
        : decision.reason === "incomplete"
          ? "some requested work is missing"
          : "summary did not match";
  const omitted = Math.max(0, length - MAX_JUDGED_OUTPUT_CHARS);
  return (
    GOAL_RUBRIC +
    ": " +
    text +
    "." +
    (omitted ? " Partial input: " + omitted + " characters omitted." : "")
  );
}

export function verificationNote(
  evidence: readonly TriggerEvidence[] | undefined,
  workerId: string,
  triggerId: string,
): string {
  const relevant = evidence?.filter(
    (e) => e.triggerId === triggerId && e.requirement.workerId === workerId,
  );
  if (!relevant?.length) return "Summary only. No independent checks linked.";
  const results = relevant.map(assessRequirement);
  if (new Set(results.map((r) => r.id)).size !== results.length)
    return "Duplicate requirement IDs. Verification unavailable.";
  const passed = results.filter((r) => r.status === "passed").length;
  const unsupported = results.filter((r) => r.unsupportedClaim).length;
  const counts = ["failed", "blocked", "stale", "running", "not-checked"].flatMap((status) => {
    const count = results.filter((r) => r.status === status).length;
    return count ? [count + " " + (status === "not-checked" ? "not checked" : status)] : [];
  });
  if (unsupported) counts.push(unsupported + " unsupported");
  return (
    "Verified " +
    passed +
    "/" +
    results.length +
    (counts.length ? ": " + counts.join(", ") : "") +
    "."
  );
}
