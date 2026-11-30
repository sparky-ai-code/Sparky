import { afterEach, describe, expect, it, vi } from "vitest";

import { applyCustomUi } from "./customUiRuntime.ts";

// A small DOM stand-in: just enough of Document for the runtime.
function makeDocument() {
  const elements = new Map<string, FakeElement>();
  class FakeElement {
    id = "";
    textContent = "";
    removed = false;
    constructor(readonly tagName: string) {}
    remove() {
      this.removed = true;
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
  return { doc: doc as unknown as Document, elements, FakeElement };
}

const globalState = globalThis as unknown as Record<string, unknown>;

afterEach(() => {
  delete globalState.__sparkyCustomUi;
  vi.restoreAllMocks();
});

describe("applyCustomUi", () => {
  it("injects CSS into a single style element and removes it when cleared", () => {
    const { doc, elements } = makeDocument();
    applyCustomUi({ revision: 1, css: "a{}", js: "" }, doc);
    expect(elements.get("sparky-custom-ui-style")?.textContent).toBe("a{}");

    applyCustomUi({ revision: 2, css: "", js: "" }, doc);
    expect(elements.has("sparky-custom-ui-style")).toBe(false);
  });

  it("does nothing when the same revision is applied again", () => {
    const { doc } = makeDocument();
    const appendSpy = vi.spyOn(doc.head, "appendChild");
    applyCustomUi({ revision: 1, css: "a{}", js: "" }, doc);
    applyCustomUi({ revision: 1, css: "a{}", js: "" }, doc);
    expect(appendSpy).toHaveBeenCalledTimes(1);
  });

  it("runs the next revision's JS after calling the previous revision's cleanups", () => {
    const { doc } = makeDocument();
    const order: string[] = [];
    const runScript = (label: string) => {
      const api = globalState.__sparkyCustomUi as { onCleanup(fn: () => void): void };
      order.push(`run:${label}`);
      api.onCleanup(() => order.push(`cleanup:${label}`));
    };
    // The runtime injects the script text; simulate its execution against the global API.
    const originalAppend = doc.head.appendChild.bind(doc.head);
    doc.head.appendChild = ((node: { textContent: string }) => {
      const label = node.textContent.includes("first") ? "first" : "second";
      runScript(label);
      return originalAppend(node as never);
    }) as typeof doc.head.appendChild;

    applyCustomUi({ revision: 1, css: "", js: "first" }, doc);
    applyCustomUi({ revision: 2, css: "", js: "second" }, doc);
    expect(order).toEqual(["run:first", "cleanup:first", "run:second"]);
  });
});
