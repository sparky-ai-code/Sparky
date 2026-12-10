import { describe, expect, it } from "vite-plus/test";
import {
  findThreadFindMatches,
  findThreadFindOccurrences,
  formatThreadFindCounter,
  stepThreadFindIndex,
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
