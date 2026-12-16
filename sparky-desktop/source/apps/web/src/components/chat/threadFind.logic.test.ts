import { describe, expect, it } from "vite-plus/test";
import {
  applyThreadFindHighlights,
  clearThreadFindHighlights,
  findThreadFindMatches,
  findThreadFindOccurrences,
  formatThreadFindCounter,
  stepThreadFindIndex,
  toThreadFindSearchText,
} from "./threadFind.logic";

describe("findThreadFindOccurrences", () => {
  it("matches case-insensitively and without overlap", () => {
    expect(findThreadFindOccurrences("Aaaa aa", "aa")).toEqual([
      { start: 0, end: 2 },
      { start: 2, end: 4 },
      { start: 5, end: 7 },
    ]);
  });

  it("returns nothing for an empty query or text", () => {
    expect(findThreadFindOccurrences("hello", "")).toEqual([]);
    expect(findThreadFindOccurrences("", "x")).toEqual([]);
  });

  it("maps offsets back to the source when lowercasing expands text", () => {
    // "İ" lowercases to two code units ("i" + combining dot), shifting later offsets.
    expect(findThreadFindOccurrences("İx", "x")).toEqual([{ start: 1, end: 2 }]);
    expect(findThreadFindOccurrences("İx", "i")).toEqual([{ start: 0, end: 1 }]);
    expect(findThreadFindOccurrences("İxİx", "x")).toEqual([
      { start: 1, end: 2 },
      { start: 3, end: 4 },
    ]);
  });

  it("preserves per-code-point fold semantics and supplementary UTF-16 offsets", () => {
    expect(findThreadFindOccurrences("ΟΣ 𐐀A", "σ")).toEqual([{ start: 1, end: 2 }]);
    expect(findThreadFindOccurrences("ΟΣ 𐐀A", "ς")).toEqual([]);
    expect(findThreadFindOccurrences("ΟΣ 𐐀A", "𐐨a")).toEqual([{ start: 3, end: 6 }]);
    expect(findThreadFindOccurrences("𐐀A", "\ud801")).toEqual([{ start: 0, end: 2 }]);
  });
});

describe("toThreadFindSearchText", () => {
  it("drops link and image destinations but keeps link text", () => {
    expect(toThreadFindSearchText("see [build](#build) now")).toBe("see build now");
    expect(toThreadFindSearchText("![logo](https://x.test/a.png) done")).toBe(" done");
    expect(toThreadFindSearchText("<https://x.test>")).toBe("https://x.test");
  });
});

describe("findThreadFindMatches", () => {
  const entries = [
    { kind: "message", message: { id: "m1", text: "run the build, then build again" } },
    { kind: "work", message: undefined },
    { kind: "message", message: { id: "m2", text: "no hits here" } },
    { kind: "message", message: { id: "m3", text: "BUILD passed" } },
  ];

  it("emits one match per occurrence in display order", () => {
    expect(findThreadFindMatches(entries, "build")).toEqual([
      { messageId: "m1", occurrence: 0 },
      { messageId: "m1", occurrence: 1 },
      { messageId: "m3", occurrence: 0 },
    ]);
  });

  it("returns nothing for a blank query", () => {
    expect(findThreadFindMatches(entries, "   ")).toEqual([]);
  });

  it("counts only text that renders for assistant markdown", () => {
    const rendered = [
      { kind: "message", message: { id: "a1", role: "assistant", text: "[build](#build)" } },
      { kind: "message", message: { id: "u1", role: "user", text: "[build](#build)" } },
    ];
    expect(findThreadFindMatches(rendered, "build")).toEqual([
      { messageId: "a1", occurrence: 0 },
      { messageId: "u1", occurrence: 0 },
      { messageId: "u1", occurrence: 1 },
    ]);
  });

  it("keeps count and display order aligned with offset matching on mixed Unicode", () => {
    const mixed = [
      { kind: "message", message: { id: "t", text: "İx i i İx" } },
      { kind: "message", message: { id: "g", text: "ΟΣ Σ ς σ" } },
      { kind: "message", message: { id: "d", text: "𐐀A 𐐨a 🔧 العربية" } },
      { kind: "message", message: { id: "a", role: "assistant", text: "![i](some-İx) [ΟΣ](Σ)" } },
      { kind: "activity", message: { id: "w", text: "workspace: İx" } },
    ];
    for (const query of ["i", "İ", "x ", "ΟΣ", "σ", "ς", "𐐨a", "🔧", "العربية", "absent"]) {
      const expected = mixed.flatMap(({ kind, message }) => {
        if (kind !== "message") return [];
        const text =
          message.role === "assistant" ? toThreadFindSearchText(message.text) : message.text;
        return findThreadFindOccurrences(text, query).map((_, occurrence) => ({
          messageId: message.id,
          occurrence,
        }));
      });
      expect(findThreadFindMatches(mixed, query)).toEqual(expected);
    }
  });
});

describe("stepThreadFindIndex", () => {
  it("wraps forward and backward", () => {
    expect(stepThreadFindIndex(2, 3, "next")).toBe(0);
    expect(stepThreadFindIndex(0, 3, "previous")).toBe(2);
    expect(stepThreadFindIndex(0, 3, "next")).toBe(1);
  });

  it("returns -1 when there are no matches", () => {
    expect(stepThreadFindIndex(0, 0, "next")).toBe(-1);
  });
});

describe("formatThreadFindCounter", () => {
  it("formats the n of m counter", () => {
    expect(formatThreadFindCounter(2, 12, "x")).toBe("3 of 12");
  });

  it("shows no results and hides for a blank query", () => {
    expect(formatThreadFindCounter(-1, 0, "x")).toBe("No results");
    expect(formatThreadFindCounter(-1, 0, " ")).toBe("");
  });
});

describe("thread find highlight ownership", () => {
  type Registry = Map<string, { ranges: unknown[] }>;

  function installFakeHighlightApi(): Registry {
    const registry: Registry = new Map();
    class FakeHighlight {
      readonly ranges: unknown[];
      constructor(...ranges: unknown[]) {
        this.ranges = ranges;
      }
    }
    const css = {
      highlights: {
        set: (name: string, highlight: { ranges: unknown[] }) => registry.set(name, highlight),
        delete: (name: string) => registry.delete(name),
      },
    };
    Object.assign(globalThis, { CSS: css, Highlight: FakeHighlight });
    return registry;
  }

  it("keeps another timeline's ranges when one timeline repaints or clears", () => {
    const registry = installFakeHighlightApi();
    const left = { id: "left" } as unknown as Range;
    const right = { id: "right" } as unknown as Range;

    applyThreadFindHighlights("left", [left], left);
    applyThreadFindHighlights("right", [right], null);
    expect(registry.get("thread-find")?.ranges).toEqual([left, right]);
    expect(registry.get("thread-find-active")?.ranges).toEqual([left]);

    clearThreadFindHighlights("left");
    expect(registry.get("thread-find")?.ranges).toEqual([right]);
    expect(registry.has("thread-find-active")).toBe(false);

    clearThreadFindHighlights("right");
    expect(registry.has("thread-find")).toBe(false);
  });
});
