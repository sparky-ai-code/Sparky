/**
 * Claude subscription usage limits shown on the Usage settings page.
 *
 * Status: the live data source and the reset action are BLOCKED. The repo has no Claude usage
 * or reset endpoint. The only subscription limit feed is `/api/sparky/codex-usage`, which reports
 * ChatGPT (OpenAI) windows and must not be presented as Claude data. Until a Claude source exists,
 * `useClaudeUsageSnapshot` returns `null` and the UI renders a "not available yet" state.
 */

export interface ClaudeUsageWindow {
  /** Share of the window already used, 0-100. */
  readonly usedPercent: number;
  /** When the window resets, epoch milliseconds. */
  readonly resetsAt: number;
  /** Length of the window, milliseconds. */
  readonly durationMs: number;
}

export interface ClaudeUsageSnapshot {
  readonly fetchedAt: number;
  /** "Current session" window. */
  readonly session: ClaudeUsageWindow | null;
  /** "Weekly limit · All models" window. Drives the weekly projection banner. */
  readonly weekly: ClaudeUsageWindow | null;
  /** "Full reset" offer under "Limit resets". */
  readonly fullReset: { readonly expiresAt: number } | null;
}

export type ClaudeUsageTone = "normal" | "warning" | "critical";

export const CLAUDE_SESSION_WINDOW_MS = 5 * 60 * 60 * 1000;
export const CLAUDE_WEEK_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/** Bar colour: blue/neutral under 60%, amber 60-85%, red above 85%. */
export function claudeUsageTone(usedPercent: number): ClaudeUsageTone {
  if (usedPercent > 85) return "critical";
  if (usedPercent >= 60) return "warning";
  return "normal";
}

export function clampPercent(value: number): number {
  return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
}

export interface ClaudeWindowProjection {
  /** Usage extrapolated to the window's reset, percent. `null` when it cannot be projected. */
  readonly projectedAtReset: number | null;
  /** Epoch ms when usage reaches 100% at the current pace. `null` when it never will in this window. */
  readonly exhaustsAt: number | null;
}

/**
 * Linear extrapolation from the pace so far: rate = used / elapsed, projected = rate * duration.
 * Projection is `null` before the window starts or after it has reset.
 */
export function projectClaudeWindowUsage(
  window: ClaudeUsageWindow,
  now: number,
): ClaudeWindowProjection {
  const windowStart = window.resetsAt - window.durationMs;
  const elapsed = now - windowStart;
  if (window.durationMs <= 0 || elapsed <= 0 || now >= window.resetsAt) {
    return { projectedAtReset: null, exhaustsAt: null };
  }
  const used = clampPercent(window.usedPercent);
  const ratePerMs = used / elapsed;
  const projectedAtReset = ratePerMs * window.durationMs;
  if (used >= 100) return { projectedAtReset, exhaustsAt: now };
  if (ratePerMs <= 0) return { projectedAtReset, exhaustsAt: null };
  return { projectedAtReset, exhaustsAt: now + (100 - used) / ratePerMs };
}

export interface ClaudeWeeklyWarning {
  /** When the weekly limit runs out at the current pace, epoch ms. */
  readonly exhaustsAt: number;
}

/** Returns a warning only when the weekly limit is projected to hit 100% before its reset. */
export function claudeWeeklyWarning(
  snapshot: ClaudeUsageSnapshot | null,
  now: number,
): ClaudeWeeklyWarning | null {
  const weekly = snapshot?.weekly;
  if (!weekly) return null;
  const { projectedAtReset, exhaustsAt } = projectClaudeWindowUsage(weekly, now);
  if (projectedAtReset === null || exhaustsAt === null) return null;
  if (projectedAtReset < 100) return null;
  return { exhaustsAt };
}

export function formatClaudeResetTime(epochMs: number): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(epochMs));
}

/** Phrase for the banner: "tonight", "today at 3:05 PM", or "Mon at 9:00 AM". */
export function formatClaudeRunOutTime(epochMs: number, now: number): string {
  const date = new Date(epochMs);
  const current = new Date(now);
  const sameDay =
    date.getFullYear() === current.getFullYear() &&
    date.getMonth() === current.getMonth() &&
    date.getDate() === current.getDate();
  const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(
    date,
  );
  if (sameDay) return date.getHours() >= 17 ? "tonight" : `today at ${time}`;
  const weekday = new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(date);
  return `${weekday} at ${time}`;
}

export function formatClaudeFullResetExpiry(epochMs: number): string {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(new Date(epochMs));
}

export function formatClaudePercentUsed(usedPercent: number): string {
  return `${Math.round(clampPercent(usedPercent))}% used`;
}

/**
 * Single wiring point for the live Claude usage feed. Returns `null` (not available) because no
 * Claude usage endpoint exists yet. Replace the body once one does; do not fabricate values here.
 */
export function useClaudeUsageSnapshot(): ClaudeUsageSnapshot | null {
  return null;
}
