import { describe, expect, it } from "vite-plus/test";

import { nearestPointIndex, tooltipPlacement } from "./usageChartHover";

describe("usage chart hover", () => {
  it("returns -1 when there are no points", () => {
    expect(nearestPointIndex([], 50)).toBe(-1);
  });

  it("picks the point whose x is closest to the pointer", () => {
    const xs = [4, 25, 50, 75, 96];
    expect(nearestPointIndex(xs, 0)).toBe(0);
    expect(nearestPointIndex(xs, 30)).toBe(1);
    expect(nearestPointIndex(xs, 38)).toBe(2);
    expect(nearestPointIndex(xs, 62)).toBe(2);
    expect(nearestPointIndex(xs, 100)).toBe(4);
  });

  it("breaks exact ties toward the earlier point", () => {
    expect(nearestPointIndex([10, 20], 15)).toBe(0);
  });

  it("places the tooltip to the right of the point when it fits", () => {
    expect(
      tooltipPlacement({
        pointX: 100,
        pointY: 100,
        width: 400,
        height: 200,
        tooltipWidth: 160,
        tooltipHeight: 60,
      }),
    ).toEqual({ left: 112, top: 70 });
  });

  it("flips the tooltip to the left of the point near the right edge", () => {
    expect(
      tooltipPlacement({
        pointX: 380,
        pointY: 100,
        width: 400,
        height: 200,
        tooltipWidth: 160,
        tooltipHeight: 60,
      }).left,
    ).toBe(208);
  });

  it("keeps the tooltip inside the chart vertically", () => {
    expect(
      tooltipPlacement({
        pointX: 100,
        pointY: 2,
        width: 400,
        height: 200,
        tooltipWidth: 160,
        tooltipHeight: 60,
      }).top,
    ).toBe(0);
    expect(
      tooltipPlacement({
        pointX: 100,
        pointY: 198,
        width: 400,
        height: 200,
        tooltipWidth: 160,
        tooltipHeight: 60,
      }).top,
    ).toBe(140);
  });
});
