/**
 * Index of the point whose x coordinate is closest to `target`. Ties go to the
 * earlier point. Returns -1 when there are no points.
 */
export function nearestPointIndex(xs: ReadonlyArray<number>, target: number): number {
  let best = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let index = 0; index < xs.length; index += 1) {
    const distance = Math.abs(xs[index]! - target);
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * Top-left position (in CSS pixels, relative to the chart box) for a tooltip
 * anchored to a point. The tooltip prefers the right side of the point and flips
 * to the left when it would overflow, then is clamped inside the chart box.
 */
export function tooltipPlacement({
  pointX,
  pointY,
  width,
  height,
  tooltipWidth,
  tooltipHeight,
  gap = 12,
}: {
  readonly pointX: number;
  readonly pointY: number;
  readonly width: number;
  readonly height: number;
  readonly tooltipWidth: number;
  readonly tooltipHeight: number;
  readonly gap?: number;
}): { readonly left: number; readonly top: number } {
  const maxLeft = Math.max(0, width - tooltipWidth);
  const maxTop = Math.max(0, height - tooltipHeight);
  const rightSide = pointX + gap;
  const left = rightSide + tooltipWidth <= width ? rightSide : pointX - gap - tooltipWidth;
  return {
    left: Math.min(maxLeft, Math.max(0, left)),
    top: Math.min(maxTop, Math.max(0, pointY - tooltipHeight / 2)),
  };
}
