import type { UiCustomization, UiDesign } from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";

import { designJsStatus, designOfLiveContent, partitionDesigns } from "./customizationLibrary.ts";

const design = (overrides: Partial<UiDesign> & { id: string }): UiDesign => ({
  name: overrides.id,
  css: "",
  js: "",
  jsApproved: false,
  archived: false,
  createdAt: 0,
  updatedAt: 0,
  ...overrides,
});

describe("partitionDesigns", () => {
  it("separates archived designs and orders each group by most recent change", () => {
    const { active, archived } = partitionDesigns([
      design({ id: "old", updatedAt: 1 }),
      design({ id: "new", updatedAt: 3 }),
      design({ id: "gone", archived: true, updatedAt: 2 }),
    ]);
    expect(active.map((d) => d.id)).toEqual(["new", "old"]);
    expect(archived.map((d) => d.id)).toEqual(["gone"]);
  });
});

describe("designOfLiveContent", () => {
  const base: UiCustomization = {
    css: "a{}",
    js: "",
    jsApproved: false,
    designs: [design({ id: "d1", css: "a{}" })],
    activeDesignId: "d1",
    revision: 2,
    previousCss: "",
    previousJs: "",
  };

  it("returns the active design when its content is applied", () => {
    expect(designOfLiveContent(base)?.id).toBe("d1");
  });

  it("ignores a stale active id whose content is no longer applied", () => {
    expect(designOfLiveContent({ ...base, css: "b{}" })).toBeUndefined();
  });
});

describe("designJsStatus", () => {
  it("reports no JavaScript, approved, or needing approval", () => {
    expect(designJsStatus(design({ id: "a" }))).toBe("none");
    expect(designJsStatus(design({ id: "b", js: "run();" }))).toBe("needs-approval");
    expect(designJsStatus(design({ id: "c", js: "run();", jsApproved: true }))).toBe("approved");
  });
});
