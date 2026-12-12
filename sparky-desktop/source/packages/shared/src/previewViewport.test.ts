import { describe, expect, it } from "vite-plus/test";

import {
  PREVIEW_VIEWPORT_PRESETS,
  previewViewportLabel,
  previewViewportPresetOrientation,
  resolvePreviewViewport,
} from "./previewViewport.ts";

describe("previewViewport", () => {
  it("resolves fill and exact freeform viewports", () => {
    expect(resolvePreviewViewport({ mode: "fill" })).toEqual({ _tag: "fill" });
    expect(resolvePreviewViewport({ mode: "freeform", width: 1024, height: 768 })).toEqual({
      _tag: "freeform",
      width: 1024,
      height: 768,
    });
  });

  it("resolves device presets in either orientation", () => {
    expect(resolvePreviewViewport({ mode: "preset", preset: "iphone-16-pro" })).toEqual({
      _tag: "preset",
      width: 402,
      height: 874,
      presetId: "iphone-16-pro",
    });
    expect(
      resolvePreviewViewport({
        mode: "preset",
        preset: "iphone-16-pro",
        orientation: "landscape",
      }),
    ).toEqual({
      _tag: "preset",
      width: 874,
      height: 402,
      presetId: "iphone-16-pro",
    });
  });

  it("offers current devices in form-factor order", () => {
    expect(PREVIEW_VIEWPORT_PRESETS.map((preset) => preset.label)).toEqual([
      "iPhone 16",
      "iPhone 16 Pro",
      "iPhone 17",
      "iPhone 17 Pro Max",
      "Pixel 9",
      "Samsung Galaxy S25",
      "Samsung Galaxy Z Fold 6",
      "Google Pixel Fold",
      "iPad Air M3",
      "iPad Pro M5",
      "Surface Pro 11",
      "Asus Zenbook Fold",
    ]);
  });

  it("keeps every preset's detail label in sync with its dimensions", () => {
    for (const preset of PREVIEW_VIEWPORT_PRESETS) {
      expect(preset.detail).toBe(`${preset.width} × ${preset.height}`);
    }
  });

  it("drops very old devices from the offered catalog", () => {
    const ids = PREVIEW_VIEWPORT_PRESETS.map((preset) => preset.id);
    for (const removed of ["iphone-se", "iphone-12-pro", "pixel-7", "nest-hub", "ipad-mini"]) {
      expect(ids).not.toContain(removed);
    }
  });

  it("formats settings for compact UI", () => {
    expect(previewViewportLabel({ _tag: "fill" })).toBe("Fill panel");
    expect(previewViewportLabel({ _tag: "freeform", width: 393, height: 852 })).toBe("393 × 852");
    expect(previewViewportPresetOrientation({ _tag: "freeform", width: 852, height: 393 })).toBe(
      "landscape",
    );
  });
});
