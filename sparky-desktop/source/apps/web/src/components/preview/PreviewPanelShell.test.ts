import { describe, expect, it } from "vite-plus/test";

import { getPreviewPanelMaxWidth, resolvePreviewPanelMaxWidth } from "./PreviewPanelShell";

describe("getPreviewPanelMaxWidth", () => {
  it("allows the panel to use 70% of an ultra-wide viewport without a pixel ceiling", () => {
    expect(getPreviewPanelMaxWidth(6_000)).toBe(4_200);
  });

  it("rounds fractional CSS pixels down", () => {
    expect(getPreviewPanelMaxWidth(2_001)).toBe(1_400);
  });
});

describe("resolvePreviewPanelMaxWidth", () => {
  it("keeps the chat column's minimum width when the fraction would squeeze it", () => {
    // 70% of 1024 is 716, but 1024 - 420 leaves chat its minimum: 604.
    expect(resolvePreviewPanelMaxWidth(1_024)).toBe(604);
  });

  it("uses the fraction when there is room for both", () => {
    // 70% of 900 is 630, and 900 - 420 = 480 is the tighter bound here.
    expect(resolvePreviewPanelMaxWidth(900)).toBe(480);
    expect(resolvePreviewPanelMaxWidth(2_000)).toBe(1_400);
  });

  it("never drops below the panel's own minimum width", () => {
    expect(resolvePreviewPanelMaxWidth(600)).toBe(360);
  });
});
