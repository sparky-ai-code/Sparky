import { describe, expect, it } from "vite-plus/test";

import { toCapturePageRect } from "./PickCaptureRect.ts";

const CSS_RECT = { x: 100, y: 40, width: 200, height: 80 };

describe("toCapturePageRect", () => {
  it("leaves the rect unchanged at zoom factor 1", () => {
    expect(toCapturePageRect(CSS_RECT, 1)).toEqual(CSS_RECT);
  });

  it("scales the rect by the guest zoom factor to match the CSS selection", () => {
    expect(toCapturePageRect(CSS_RECT, 1.5)).toEqual({
      x: 150,
      y: 60,
      width: 300,
      height: 120,
    });
  });

  it("scales up at zoom factors above 1", () => {
    expect(toCapturePageRect(CSS_RECT, 2)).toEqual({
      x: 200,
      y: 80,
      width: 400,
      height: 160,
    });
  });

  it("floors the origin and ceils the size so the crop still covers the selection", () => {
    expect(toCapturePageRect({ x: 10, y: 10, width: 10.2, height: 10.2 }, 1.25)).toEqual({
      x: 12,
      y: 12,
      width: 13,
      height: 13,
    });
  });

  it("falls back to zoom factor 1 for invalid zoom values", () => {
    expect(toCapturePageRect(CSS_RECT, 0)).toEqual(CSS_RECT);
    expect(toCapturePageRect(CSS_RECT, -2)).toEqual(CSS_RECT);
    expect(toCapturePageRect(CSS_RECT, Number.NaN)).toEqual(CSS_RECT);
  });
});
