export type ChartPoint = { readonly x: number; readonly y: number };

function round(value: number): number {
  return Number(value.toFixed(2));
}

/**
 * Tangent slope at each point using the Fritsch–Butland harmonic rule. Between two
 * segments that rise or fall in the same direction the tangent stays within three
 * times the smaller neighbouring slope, so the curve never overshoots a data point.
 * Where the direction changes (a peak or trough) the tangent is flat.
 */
function monotoneTangents(points: ReadonlyArray<ChartPoint>): number[] {
  const count = points.length;
  const slopes: number[] = [];
  for (let index = 0; index < count - 1; index += 1) {
    const from = points[index]!;
    const to = points[index + 1]!;
    slopes.push((to.y - from.y) / (to.x - from.x));
  }
  const tangents: number[] = [];
  for (let index = 0; index < count; index += 1) {
    if (index === 0) {
      tangents.push(slopes[0]!);
      continue;
    }
    if (index === count - 1) {
      tangents.push(slopes[count - 2]!);
      continue;
    }
    const before = slopes[index - 1]!;
    const after = slopes[index]!;
    if (before === 0 || after === 0 || Math.sign(before) !== Math.sign(after)) {
      tangents.push(0);
      continue;
    }
    const widthBefore = points[index]!.x - points[index - 1]!.x;
    const widthAfter = points[index + 1]!.x - points[index]!.x;
    tangents.push(
      (3 * (widthBefore + widthAfter)) /
        ((2 * widthAfter + widthBefore) / before + (widthAfter + 2 * widthBefore) / after),
    );
  }
  return tangents;
}

/**
 * Smooth SVG path through the points (cubic Bézier segments, monotone between
 * neighbours). Returns an empty string for no points.
 */
export function smoothLinePath(points: ReadonlyArray<ChartPoint>): string {
  if (points.length === 0) return "";
  const first = points[0]!;
  if (points.length === 1) return `M${round(first.x)} ${round(first.y)}`;
  const tangents = monotoneTangents(points);
  let path = `M${round(first.x)} ${round(first.y)}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const from = points[index]!;
    const to = points[index + 1]!;
    const third = (to.x - from.x) / 3;
    const firstControlX = from.x + third;
    const firstControlY = from.y + tangents[index]! * third;
    const secondControlX = to.x - third;
    const secondControlY = to.y - tangents[index + 1]! * third;
    path += ` C${round(firstControlX)} ${round(firstControlY)} ${round(secondControlX)} ${round(
      secondControlY,
    )} ${round(to.x)} ${round(to.y)}`;
  }
  return path;
}

/** Filled area under the smooth line, closed down to the baseline. */
export function smoothAreaPath(
  points: ReadonlyArray<ChartPoint>,
  baseline: number,
  line = smoothLinePath(points),
): string {
  if (points.length === 0) return "";
  const first = points[0]!;
  const last = points[points.length - 1]!;
  return `${line} L${round(last.x)} ${baseline} L${round(first.x)} ${baseline} Z`;
}
