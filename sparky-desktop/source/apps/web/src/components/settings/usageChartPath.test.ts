import { describe, expect, it } from "vite-plus/test";

import { smoothAreaPath, smoothLinePath } from "./usageChartPath";

function pathNumbers(path: string): number[] {
  return (path.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
}

describe("usage chart smoothing", () => {
  it("returns empty geometry for no points and a bare move for one point", () => {
    expect(smoothLinePath([])).toBe("");
    expect(smoothAreaPath([], 240)).toBe("");
    expect(smoothLinePath([{ x: 50, y: 20 }])).toBe("M50 20");
  });

  it("draws one cubic segment per gap between points instead of straight lines", () => {
    const path = smoothLinePath([
      { x: 4, y: 100 },
      { x: 50, y: 60 },
      { x: 96, y: 20 },
    ]);
    expect(path.startsWith("M4 100")).toBe(true);
    expect(path.match(/C/g)).toHaveLength(2);
    expect(path).not.toContain("L");
  });

  it("does not overshoot a sharp jump between flat stretches", () => {
    const points = [
      { x: 0, y: 100 },
      { x: 33, y: 100 },
      { x: 66, y: 0 },
      { x: 100, y: 0 },
    ];
    const path = smoothLinePath(points);
    // Numbers after the move-to come in x,y pairs: control 1, control 2, end point.
    const values = pathNumbers(path).slice(2);
    const yValues = values.filter((_, index) => index % 2 === 1);
    for (const y of yValues) {
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(100);
    }
  });

  it("closes the area down to the baseline", () => {
    const area = smoothAreaPath(
      [
        { x: 4, y: 20 },
        { x: 96, y: 200 },
      ],
      240,
    );
    expect(area.endsWith("L96 240 L4 240 Z")).toBe(true);
  });
});

it("reuses the stroke boundary exactly when a smooth line is already available", () => {
  const samples = [
    [],
    [{ x: 50, y: 20 }],
    [
      { x: 4, y: 24.8 },
      { x: 50, y: 10 },
      { x: 96, y: 146 },
    ],
  ];
  for (const points of samples) {
    expect(smoothAreaPath(points, 240, smoothLinePath(points))).toBe(smoothAreaPath(points, 240));
  }
});
