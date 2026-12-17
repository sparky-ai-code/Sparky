import { describe, expect, it } from "vite-plus/test";

import { startPickStroke } from "./PickStroke.ts";

type Point = { x: number; y: number };

function reference(points: readonly Point[], width: number) {
  const first = points[0]!;
  let path = `M ${first.x} ${first.y}`;
  for (let index = 1; index < points.length - 1; index += 1) {
    const current = points[index]!;
    const next = points[index + 1]!;
    path += ` Q ${current.x} ${current.y} ${(current.x + next.x) / 2} ${(current.y + next.y) / 2}`;
  }
  const last = points[points.length - 1]!;
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const padding = width + 3;
  const left = Math.min(...xs) - padding;
  const top = Math.min(...ys) - padding;
  const right = Math.max(...xs) + padding;
  const bottom = Math.max(...ys) + padding;
  return {
    path: `${path} L ${last.x} ${last.y}`,
    bounds: { x: left, y: top, width: right - left, height: bottom - top },
  };
}

describe("startPickStroke", () => {
  it("keeps the initial point, draws a two-point line, and replaces its tail with a midpoint curve", () => {
    const first = { x: 2, y: 1 };
    const second = { x: 4, y: -3 };
    const third = { x: -2, y: 5 };
    const stroke = startPickStroke(first, 4);

    expect(stroke.points).toEqual([first]);
    expect(stroke.append(second)).toEqual({
      path: "M 2 1 L 4 -3",
      bounds: { x: -5, y: -10, width: 16, height: 18 },
    });
    expect(stroke.append(third)).toEqual({
      path: "M 2 1 Q 4 -3 1 1 L -2 5",
      bounds: { x: -9, y: -10, width: 20, height: 22 },
    });
    expect(stroke.points).toEqual([first, second, third]);
  });

  it("matches the full prior path and padded bounds at every step of long freehand lines", () => {
    for (const width of [1, 4, 13.5]) {
      const first = { x: -0, y: 1024.125 };
      const points = [first];
      const stroke = startPickStroke(first, width);
      for (let index = 1; index <= 400; index += 1) {
        const next =
          index % 11 === 0
            ? points[points.length - 1]!
            : { x: (index % 13) * Math.sin(index) * 100, y: Math.cos(index) * 252.25 };
        points.push(next);
        expect(stroke.append(next)).toEqual(reference(points, width));
      }
      expect(stroke.points).toEqual(points);
    }
  });

  it("does not edit previously captured bounds or change an earlier completed stroke", () => {
    const first = startPickStroke({ x: 0, y: 0 }, 4);
    const old = first.append({ x: 1, y: 2 });
    const nextStroke = startPickStroke({ x: 9, y: 8 }, 4);
    nextStroke.append({ x: 10, y: 20 });
    first.append({ x: -3, y: -4 });
    expect(old.bounds).toEqual({ x: -7, y: -7, width: 15, height: 16 });
    expect(nextStroke.points).toEqual([
      { x: 9, y: 8 },
      { x: 10, y: 20 },
    ]);
  });
});
