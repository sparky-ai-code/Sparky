// Pure leader logic: no React, no RPC. Kept separate so the reorganize rule,
// avatar state and bubble text can be tested without a running app.

/** The leader must reorganize its memory at least this often while idle. */
export const LEADER_REORGANIZE_INTERVAL_MS = 48 * 60 * 60 * 1000;

/** Title given to the leader's thread so it can be recognized in the thread list. */
export const LEADER_THREAD_TITLE = "Leader";

/** Memory file the leader keeps in its own workspace, separate from global memories. */
export const LEADER_MEMORY_FILE = "LEADER_MEMORY.md";

export const LEADER_REORGANIZE_PROMPT = [
  `Reorganize your leader memory now. Read ${LEADER_MEMORY_FILE} in your workspace (create it if missing).`,
  "Merge duplicates, drop facts that are stale or superseded, and group what remains under short headings.",
  "Keep only durable facts about the user, their projects, and their preferences.",
  `Write the result back to ${LEADER_MEMORY_FILE}. Reply with one line saying what changed.`,
].join(" ");

export type LeaderAvatarState = "idle" | "thinking" | "working" | "blocked" | "done";

/**
 * True when the leader's memory should be reorganized now. A leader that has
 * never reorganized is due immediately; an unreadable timestamp counts as never.
 */
export function isLeaderReorganizeDue(
  lastReorganizedAt: string | null,
  nowMs: number,
  isBusy: boolean,
): boolean {
  if (isBusy) {
    return false;
  }
  if (lastReorganizedAt === null) {
    return true;
  }
  const lastMs = Date.parse(lastReorganizedAt);
  if (Number.isNaN(lastMs)) {
    return true;
  }
  return nowMs - lastMs >= LEADER_REORGANIZE_INTERVAL_MS;
}

/** Maps the leader thread's latest turn state to the avatar's animation state. */
export function deriveLeaderAvatarState(
  latestTurnState: "running" | "interrupted" | "completed" | "error" | null | undefined,
): LeaderAvatarState {
  switch (latestTurnState) {
    case "running":
      return "working";
    case "error":
      return "blocked";
    case "completed":
      return "done";
    default:
      return "idle";
  }
}

type ActivityLike = {
  readonly kind: string;
  readonly summary: string;
  readonly payload?: unknown;
};

const ACTIVITY_PHRASES: ReadonlyArray<readonly [RegExp, string]> = [
  [/sparky_thread_(message|steer)/, "Messaging a thread"],
  [/sparky_thread_create/, "Starting a new thread"],
  [/sparky_thread_read|sparky_threads_list|sparky_project_branches/, "Checking on threads"],
  [/sparky_thread_models/, "Looking up models"],
  [/setting/, "Changing a setting"],
  [/project/, "Working on a project"],
  [/memory/, "Organizing memory"],
];

/**
 * Turns one activity into a short bubble line, or null when it should stay
 * quiet. Routine tool completions are skipped so the bubbles read as status,
 * not as a log.
 */
export function describeLeaderActivity(activity: ActivityLike): string | null {
  if (activity.kind === "runtime.error") {
    return "Hit a snag, retrying or waiting on you";
  }
  if (activity.kind === "approval.requested" || activity.kind === "user-input.requested") {
    return "Waiting for your answer";
  }
  if (activity.kind === "tool.started" || activity.kind === "tool.updated") {
    let haystack = `${activity.kind} ${activity.summary}`;
    try {
      haystack += ` ${JSON.stringify(activity.payload ?? {}).slice(0, 2000)}`;
    } catch {
      // Circular or unserializable payloads fall through to the generic line.
    }
    const lowered = haystack.toLowerCase();
    for (const [pattern, phrase] of ACTIVITY_PHRASES) {
      if (pattern.test(lowered)) {
        return phrase;
      }
    }
    return "Working on it";
  }
  if (activity.kind === "task.started" || activity.kind === "task.progress") {
    const summary = activity.summary.trim();
    return summary.length > 0 ? summary.slice(0, 120) : "Working on it";
  }
  return null;
}
