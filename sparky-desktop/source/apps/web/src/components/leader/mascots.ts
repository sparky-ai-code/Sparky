import { validateAvatar, type AvatarDefinition } from "open-bot-avatar";
import { DEFAULT_LEADER_MASCOT_ID } from "@sparky/contracts/settings";

import catalog from "./mascotGallery.json";

export interface LeaderMascot {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  readonly definition: AvatarDefinition;
  /** Center of the drawn shape in the 0..100 avatar box; null when it cannot be measured. */
  readonly center: { readonly x: number; readonly y: number } | null;
}

/**
 * Center of the bounding box of a path's coordinates, in the 0..100 box. The
 * gallery paths use absolute commands only, so every number is an x,y pair.
 * Relative commands (lowercase) return null rather than a wrong center.
 */
function pathCenter(path: string): { x: number; y: number } | null {
  if (/[a-z]/.test(path.replace(/[zZ]/g, ""))) {
    return null;
  }
  const numbers = path.match(/-?\d*\.?\d+/g)?.map(Number) ?? [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let index = 0; index + 1 < numbers.length; index += 2) {
    const x = numbers[index] ?? 0;
    const y = numbers[index + 1] ?? 0;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return null;
  }
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
}

/**
 * Mascots from the open-bot-avatar gallery (MIT, Copyright (c) 2026 Dominik
 * Scholz). Each definition is re-validated here so a malformed entry is
 * dropped instead of crashing the sidebar.
 */
export const LEADER_MASCOTS: ReadonlyArray<LeaderMascot> = catalog.mascots.flatMap((entry) => {
  const result = validateAvatar(entry.definition);
  return result.ok
    ? [
        {
          id: entry.id,
          name: entry.name,
          color: entry.color,
          definition: result.value,
          center: pathCenter(result.value.body.path),
        },
      ]
    : [];
});

export function resolveLeaderMascot(id: string): LeaderMascot {
  const mascot =
    LEADER_MASCOTS.find((candidate) => candidate.id === id) ??
    LEADER_MASCOTS.find((candidate) => candidate.id === DEFAULT_LEADER_MASCOT_ID) ??
    LEADER_MASCOTS[0];
  if (!mascot) {
    throw new Error("The leader mascot gallery is empty.");
  }
  return mascot;
}
