import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { applyCustomUi } from "./customUiRuntime.ts";

// A small DOM stand-in: just enough of Document for the runtime.
function makeDocument() {
  const elements = new Map<string, FakeElement>();
  class FakeElement {
    id = "";
    textContent = "";
    constructor(readonly tagName: string) {}
    remove() {
      if (this.id) elements.delete(this.id);
    }
  }
  const head = {
    appendChild(node: FakeElement) {
      if (node.id) elements.set(node.id, node);
      return node;
    },
  };
  const doc = {
    documentElement: { tagName: "HTML" },
    head,
    createElement: (tag: string) => new FakeElement(tag),
    getElementById: (id: string) => elements.get(id) ?? null,
  };
  return { doc: doc as unknown as Document, elements, head, FakeElement };
}

const globalState = globalThis as unknown as Record<string, unknown>;

afterEach(() => {
  delete globalState.__sparkyCustomUi;
  vi.restoreAllMocks();
});

const source = (
  overrides: Partial<{ revision: number; css: string; js: string; jsApproved: boolean }> = {},
) => ({
  revision: 1,
  css: "",
  js: "",
  jsApproved: false,
  ...overrides,
});

describe("applyCustomUi", () => {
  it("injects CSS into a single style element and removes it when cleared", () => {
    const { doc, elements } = makeDocument();
    applyCustomUi(source({ revision: 1, css: "a{}" }), doc);
    expect(elements.get("sparky-custom-ui-style")?.textContent).toBe("a{}");

    applyCustomUi(source({ revision: 2 }), doc);
    expect(elements.has("sparky-custom-ui-style")).toBe(false);
  });

  it("does nothing when the same revision is applied again", () => {
    const { doc, head } = makeDocument();
    const appendSpy = vi.spyOn(head, "appendChild");
    applyCustomUi(source({ revision: 1, css: "a{}" }), doc);
    applyCustomUi(source({ revision: 1, css: "a{}" }), doc);
    expect(appendSpy).toHaveBeenCalledTimes(1);
  });

  it("does not run JavaScript until the user approves it", () => {
    const { doc, head } = makeDocument();
    const appendSpy = vi.spyOn(head, "appendChild");
    applyCustomUi(source({ revision: 1, js: "window.ran = true;", jsApproved: false }), doc);
    expect(appendSpy).not.toHaveBeenCalled();
  });

  it("runs the next revision's JS after calling the previous revision's cleanups", () => {
    const { doc, head } = makeDocument();
    const order: string[] = [];
    const originalAppend = head.appendChild.bind(head);
    head.appendChild = ((node: { textContent: string }) => {
      const label = node.textContent.includes("first") ? "first" : "second";
      const api = globalState.__sparkyCustomUi as { onCleanup(fn: () => void): void };
      order.push(`run:${label}`);
      api.onCleanup(() => order.push(`cleanup:${label}`));
      return originalAppend(node as never);
    }) as typeof head.appendChild;

    applyCustomUi(source({ revision: 1, js: "first", jsApproved: true }), doc);
    applyCustomUi(source({ revision: 2, js: "second", jsApproved: true }), doc);
    expect(order).toEqual(["run:first", "cleanup:first", "run:second"]);
  });

  it("runs a cleanup registered after its revision was replaced immediately", () => {
    const { doc, head } = makeDocument();
    const cleanup = vi.fn();
    let registerLate: ((fn: () => void) => void) | undefined;
    const originalAppend = head.appendChild.bind(head);
    head.appendChild = ((node: { textContent: string }) => {
      const api = globalState.__sparkyCustomUi as { onCleanup(fn: () => void): void };
      registerLate = (fn) => api.onCleanup(fn);
      return originalAppend(node as never);
    }) as typeof head.appendChild;

    applyCustomUi(source({ revision: 1, js: "a", jsApproved: true }), doc);
    // Revision 2 replaces revision 1 before its async work finishes.
    applyCustomUi(source({ revision: 2 }), doc);
    registerLate?.(cleanup);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });
});
