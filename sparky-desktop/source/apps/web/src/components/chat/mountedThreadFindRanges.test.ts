import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { createMountedThreadFindRangeCache } from "./mountedThreadFindRanges";
import { collectThreadFindRanges } from "./threadFind.logic";

vi.mock("./threadFind.logic", () => ({ collectThreadFindRanges: vi.fn(() => []) }));

class ElementFixture {
  readonly nodeType = 1;
  children: ElementFixture[] = [];
  constructor(
    readonly isMessage = false,
    readonly parentElement: ElementFixture | null = null,
  ) {
    parentElement?.children.push(this);
  }
  closest(): ElementFixture | null {
    return this.isMessage ? this : (this.parentElement?.closest() ?? null);
  }
  contains(node: ElementFixture): boolean {
    return node === this || this.children.some((child) => child.contains(node));
  }
  querySelectorAll(): ElementFixture[] {
    return this.children.flatMap((child) => [
      ...(child.isMessage ? [child] : []),
      ...child.querySelectorAll(),
    ]);
  }
  asElement(): Element {
    return this as unknown as Element;
  }
}

function record(target: object, addedNodes: readonly ElementFixture[] = []): MutationRecord {
  return { target, addedNodes } as unknown as MutationRecord;
}

describe("mounted thread find ranges", () => {
  beforeEach(() => vi.clearAllMocks());

  it("does not re-read unaffected rows, even if they have no matches", () => {
    const viewport = new ElementFixture();
    const first = new ElementFixture(true, viewport);
    const second = new ElementFixture(true, viewport);
    const text = { nodeType: 3, parentElement: first };
    const cache = createMountedThreadFindRangeCache(viewport.asElement(), "test");
    cache.read(first.asElement());
    cache.read(second.asElement());
    cache.invalidate([record(text)]);
    cache.read(first.asElement());
    cache.read(second.asElement());
    expect(vi.mocked(collectThreadFindRanges).mock.calls).toEqual([
      [first.asElement(), "test"],
      [second.asElement(), "test"],
      [first.asElement(), "test"],
    ]);
  });

  it("refreshes moved and nested rows when a containing subtree is inserted", () => {
    const viewport = new ElementFixture();
    const wrapper = new ElementFixture(false, viewport);
    const parent = new ElementFixture(true, wrapper);
    const nested = new ElementFixture(true, parent);
    const cache = createMountedThreadFindRangeCache(viewport.asElement(), "project");
    cache.read(parent.asElement());
    cache.read(nested.asElement());
    cache.invalidate([record(viewport, [wrapper])]);
    cache.read(parent.asElement());
    cache.read(nested.asElement());
    expect(vi.mocked(collectThreadFindRanges)).toHaveBeenCalledTimes(4);
  });
});
