import type { ThreadHeartbeat } from "@sparky/contracts";

/** Compact duration for a heartbeat delay or countdown: "45s", "5m", "1h", "1h 30m". */
export function formatHeartbeatSeconds(totalSeconds: number): string {
  const seconds = Math.max(0, Math.ceil(totalSeconds));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder === 0 ? `${hours}h` : `${hours}h ${remainder}m`;
}

/**
 * Chip text. A one-shot beat reads "Wakes in 4m". A recurring beat also shows
 * its interval: "Every 5m · next in 3m".
 */
export function heartbeatChipLabel(heartbeat: ThreadHeartbeat, nowMs: number): string {
  const untilNext = (Date.parse(heartbeat.nextFireAt) - nowMs) / 1000;
  const countdown = formatHeartbeatSeconds(untilNext);
  return heartbeat.recurring
    ? `Every ${formatHeartbeatSeconds(heartbeat.delaySeconds)} · next in ${countdown}`
    : `Wakes in ${countdown}`;
}
