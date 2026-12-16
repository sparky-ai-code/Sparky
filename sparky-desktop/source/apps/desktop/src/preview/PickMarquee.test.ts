import { describe, expect, it } from "vite-plus/test";

import { marqueeIntersects, selectMarqueeTargets } from "./PickMarquee.ts";
import type { MarqueeTargetBox } from "./PickMarquee.ts";

interface FakeNode {
  readonly name: string;
  readonly parent: FakeNode | null;
  readonly box: MarqueeTargetBox;
}

const node = (name: string, parent: FakeNode | null, box: MarqueeTargetBox): FakeNode => ({
  name,
  parent,
  box,
});

const toCandidates = (nodes: ReadonlyArray<FakeNode>) =>
  nodes.map((item) => ({ item, box: item.box }));

const parentOf = (item: FakeNode): FakeNode | null => item.parent;

const MARQUEE = { x: 100, y: 100, width: 100, height: 100 };

const names = (result: ReadonlyArray<FakeNode>): string[] => result.map((item) => item.name);

describe("marqueeIntersects", () => {
  it("counts a box that straddles the marquee edge even when its centre is outside", () => {
    // Spans x 70..110. Its centre (90) is outside the marquee, but it overlaps it.
    expect(marqueeIntersects(MARQUEE, { left: 70, top: 150, width: 40, height: 20 })).toBe(true);
  });

  it("counts a box that fully contains the marquee", () => {
    expect(marqueeIntersects(MARQUEE, { left: 0, top: 0, width: 500, height: 500 })).toBe(true);
  });

  it("counts a box whose edge only touches the marquee", () => {
    expect(marqueeIntersects(MARQUEE, { left: 40, top: 150, width: 60, height: 20 })).toBe(true);
  });

  it("rejects a box that is fully outside the marquee", () => {
    expect(marqueeIntersects(MARQUEE, { left: 300, top: 150, width: 40, height: 20 })).toBe(false);
    expect(marqueeIntersects(MARQUEE, { left: 150, top: 300, width: 40, height: 20 })).toBe(false);
  });
});

describe("selectMarqueeTargets", () => {
  it("selects a leaf that straddles the marquee edge", () => {
    const leaf = node("leaf", null, { left: 70, top: 150, width: 40, height: 20 });
    expect(names(selectMarqueeTargets(toCandidates([leaf]), MARQUEE, 20, parentOf))).toEqual([
      "leaf",
    ]);
  });

  it("keeps a container when none of its descendants match", () => {
    const card = node("card", null, { left: 0, top: 0, width: 400, height: 400 });
    const far = node("far", card, { left: 300, top: 300, width: 40, height: 20 });
    expect(names(selectMarqueeTargets(toCandidates([card, far]), MARQUEE, 20, parentOf))).toEqual([
      "card",
    ]);
  });

  it("drops ancestors of a matched element so a button does not pull in its wrappers", () => {
    const root = node("root", null, { left: 0, top: 0, width: 1000, height: 1000 });
    const card = node("card", root, { left: 0, top: 0, width: 400, height: 400 });
    const button = node("button", card, { left: 110, top: 110, width: 30, height: 30 });
    expect(
      names(selectMarqueeTargets(toCandidates([root, card, button]), MARQUEE, 20, parentOf)),
    ).toEqual(["button"]);
  });

  it("selects every matching descendant and drops the shared container", () => {
    const card = node("card", null, { left: 0, top: 0, width: 400, height: 400 });
    const small = node("small", card, { left: 110, top: 110, width: 10, height: 10 });
    const large = node("large", card, { left: 130, top: 130, width: 20, height: 20 });
    expect(
      names(selectMarqueeTargets(toCandidates([card, small, large]), MARQUEE, 20, parentOf)),
    ).toEqual(["small", "large"]);
  });

  it("ignores boxes smaller than the minimum size", () => {
    const sliver = node("sliver", null, { left: 110, top: 110, width: 1, height: 40 });
    expect(names(selectMarqueeTargets(toCandidates([sliver]), MARQUEE, 20, parentOf))).toEqual([]);
  });

  it("returns nothing when no target intersects, so the caller can fall back to a region", () => {
    const far = node("far", null, { left: 400, top: 400, width: 40, height: 40 });
    expect(selectMarqueeTargets(toCandidates([far]), MARQUEE, 20, parentOf)).toEqual([]);
  });

  it("preserves tie order after discarding matching ancestors and over-limit siblings", () => {
    const wide = { left: 0, top: 0, width: 300, height: 300 };
    const root = node("root", null, wide);
    const children = Array.from({ length: 80 }, (_, index) =>
      node(`child-${index}`, root, { left: 100, top: 100, width: 3 + (index % 3), height: 2 }),
    );
    const candidates = toCandidates([root, ...children]);
    const expected = children
      .toSorted((left, right) => left.box.width - right.box.width)
      .slice(0, 20);
    expect(selectMarqueeTargets(candidates, MARQUEE, 20, parentOf)).toEqual(expected);
    expect(selectMarqueeTargets(candidates, MARQUEE, 20.5, parentOf)).toEqual(expected);
    expect(selectMarqueeTargets(candidates, MARQUEE, Number.NaN, parentOf)).toEqual([]);
    expect(selectMarqueeTargets(candidates, MARQUEE, -79, parentOf)).toEqual(expected.slice(0, 1));
  });

  it("returns the smallest matches first and caps the result at the limit", () => {
    const nodes = Array.from({ length: 25 }, (_, index) =>
      node(`n${index}`, null, { left: 110, top: 110, width: index + 2, height: 2 }),
    );
    const result = names(selectMarqueeTargets(toCandidates(nodes), MARQUEE, 20, parentOf));
    expect(result).toHaveLength(20);
    expect(result[0]).toBe("n0");
    expect(result.at(-1)).toBe("n19");
  });
});
