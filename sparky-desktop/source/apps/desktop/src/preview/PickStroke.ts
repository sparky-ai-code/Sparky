import type { PreviewAnnotationPoint, PreviewAnnotationRect } from "@sparky/contracts";

/** Accumulates one freehand stroke without rebuilding its settled curves or re-scanning its points. */
export function startPickStroke(
  first: PreviewAnnotationPoint,
  width: number,
): {
  readonly points: ReadonlyArray<PreviewAnnotationPoint>;
  readonly append: (point: PreviewAnnotationPoint) => {
    path: string;
    bounds: PreviewAnnotationRect;
  };
} {
  const points = [first];
  const padding = width + 3;
  let pathPrefix = `M ${first.x} ${first.y}`;
  let minX = first.x;
  let minY = first.y;
  let maxX = first.x;
  let maxY = first.y;

  return {
    points,
    append: (point) => {
      if (points.length > 1) {
        const previous = points[points.length - 1]!;
        // The only newly settled quadratic replaces the previous preview's final line.
        pathPrefix += ` Q ${previous.x} ${previous.y} ${(previous.x + point.x) / 2} ${(previous.y + point.y) / 2}`;
      }
      points.push(point);
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
      const left = minX - padding;
      const top = minY - padding;
      const right = maxX + padding;
      const bottom = maxY + padding;

      return {
        path: `${pathPrefix} L ${point.x} ${point.y}`,
        bounds: { x: left, y: top, width: right - left, height: bottom - top },
      };
    },
  };
}
