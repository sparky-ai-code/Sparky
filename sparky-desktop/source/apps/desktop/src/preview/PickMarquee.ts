// Pure marquee selection rules for the element picker. Kept free of DOM and
// Electron imports so the rules can be unit tested directly.

export const MIN_MARQUEE_TARGET_SIZE = 2;

export interface MarqueeRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface MarqueeTargetBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface MarqueeCandidate<T> {
  readonly item: T;
  readonly box: MarqueeTargetBox;
}

// A target is selected when any part of it overlaps the marquee, so a box that
// straddles the marquee edge still counts. Edges that only touch also count.
export function marqueeIntersects(marquee: MarqueeRect, box: MarqueeTargetBox): boolean {
  const right = box.left + box.width;
  const bottom = box.top + box.height;
  return !(
    right < marquee.x ||
    box.left > marquee.x + marquee.width ||
    bottom < marquee.y ||
    box.top > marquee.y + marquee.height
  );
}

// Returns up to `limit` items whose boxes intersect the marquee, smallest first.
// Containers are kept. An ancestor is dropped when one of its descendants is also
// a match, so a marquee over a button selects the button and not every wrapper
// around it. A container with no matching descendant is kept.
export function selectMarqueeTargets<T>(
  candidates: ReadonlyArray<MarqueeCandidate<T>>,
  marquee: MarqueeRect,
  limit: number,
  parentOf: (item: T) => T | null,
): T[] {
  const matches = candidates.filter(
    ({ box }) =>
      box.width >= MIN_MARQUEE_TARGET_SIZE &&
      box.height >= MIN_MARQUEE_TARGET_SIZE &&
      marqueeIntersects(marquee, box),
  );
  const matched = new Set(matches.map(({ item }) => item));
  const ancestors = new Set<T>();
  for (const item of matched) {
    // Each ancestor is walked once. Stop at the first ancestor already seen,
    // because its own ancestors were added when it was first seen.
    let parent = parentOf(item);
    while (parent !== null && !ancestors.has(parent)) {
      ancestors.add(parent);
      parent = parentOf(parent);
    }
  }
  const cap = Math.trunc(limit);
  if (cap === 0) return [];

  // The desktop preload normally asks for 20 elements. Keep an ordered
  // shortlist instead of sorting every matching node on a crowded page.
  // Retain Array.slice semantics for unusual callers and large limits.
  if (!Number.isFinite(cap) || cap < 0 || cap > 64 || matches.length <= cap) {
    return matches
      .filter(({ item }) => !ancestors.has(item))
      .sort((left, right) => left.box.width * left.box.height - right.box.width * right.box.height)
      .slice(0, limit)
      .map(({ item }) => item);
  }

  const smallest: Array<{ item: T; area: number }> = [];
  for (const { item, box } of matches) {
    if (ancestors.has(item)) continue;
    const area = box.width * box.height;
    const largest = smallest[cap - 1];
    if (largest !== undefined && area >= largest.area) continue;

    // Insert after ties, preserving the document order of equal-area boxes.
    let lower = 0;
    let upper = smallest.length;
    while (lower < upper) {
      const middle = (lower + upper) >>> 1;
      if (smallest[middle]!.area <= area) lower = middle + 1;
      else upper = middle;
    }
    smallest.splice(lower, 0, { item, area });
    if (smallest.length > cap) smallest.pop();
  }
  return smallest.map(({ item }) => item);
}
