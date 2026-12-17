import { describe, expect, it } from "vite-plus/test";
import { syncTimelineMinimapMarkers } from "./timelineMinimapMarkers";

function strip(initial?: "true" | "false") {
  let value = initial;
  let writes = 0;
  const dataset = {
    get inView() {
      return value;
    },
    set inView(next: "true" | "false" | undefined) {
      value = next;
      writes += 1;
    },
  };
  return { el: { dataset } as unknown as HTMLSpanElement, counts: () => ({ value, writes }) };
}

describe("syncTimelineMinimapMarkers", () => {
  it("repaints only changed markers and finds the first visible row", () => {
    const a = strip("false");
    const b = strip("false");
    const map = new Map([
      ["a", a.el],
      ["b", b.el],
    ]);
    const items = [
      { id: "missing", rowIndex: 0 },
      { id: "a", rowIndex: 1 },
      { id: "b", rowIndex: 2 },
    ];

    expect(syncTimelineMinimapMarkers(items, map, (row) => row === 1)).toBe(a.el);
    expect(syncTimelineMinimapMarkers(items, map, (row) => row === 1)).toBe(a.el);
    expect(a.counts()).toEqual({ value: "true", writes: 1 });
    expect(b.counts()).toEqual({ value: "false", writes: 0 });
    expect(syncTimelineMinimapMarkers(items, map, (row) => row === 2)).toBe(b.el);
    expect(a.counts()).toEqual({ value: "false", writes: 2 });
    expect(b.counts()).toEqual({ value: "true", writes: 1 });
  });

  it("keeps rows leaving the viewport and replacement strips correct", () => {
    const marker = strip("true");
    const replacement = strip();
    const items = [{ id: "a", rowIndex: 0 }];
    expect(syncTimelineMinimapMarkers(items, new Map([["a", marker.el]]), () => false)).toBeNull();
    expect(marker.counts().value).toBe("false");
    expect(syncTimelineMinimapMarkers(items, new Map([["a", replacement.el]]), () => true)).toBe(
      replacement.el,
    );
    expect(replacement.counts()).toEqual({ value: "true", writes: 1 });
  });
});
