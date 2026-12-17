import { describe, expect, it } from "vite-plus/test";

import {
  compareRankedSearchResults,
  insertRankedSearchResult,
  normalizeSearchQuery,
  scoreQueryMatch,
  scoreSubsequenceMatch,
} from "./searchRanking.ts";

describe("normalizeSearchQuery", () => {
  it("trims and lowercases queries", () => {
    expect(normalizeSearchQuery("  UI  ")).toBe("ui");
  });

  it("can strip leading trigger characters", () => {
    expect(normalizeSearchQuery("  $ui", { trimLeadingPattern: /^\$+/ })).toBe("ui");
  });
});

describe("scoreQueryMatch", () => {
  it("prefers exact matches over broader contains matches", () => {
    expect(
      scoreQueryMatch({
        value: "ui",
        query: "ui",
        exactBase: 0,
        prefixBase: 10,
        includesBase: 20,
      }),
    ).toBe(0);

    expect(
      scoreQueryMatch({
        value: "building native ui",
        query: "ui",
        exactBase: 0,
        prefixBase: 10,
        boundaryBase: 20,
        includesBase: 30,
      }),
    ).toBeGreaterThan(0);
  });

  it("treats boundary matches as stronger than generic contains matches", () => {
    const boundaryScore = scoreQueryMatch({
      value: "gh-fix-ci",
      query: "fix",
      exactBase: 0,
      prefixBase: 10,
      boundaryBase: 20,
      includesBase: 30,
      boundaryMarkers: ["-"],
    });
    const containsScore = scoreQueryMatch({
      value: "highfixci",
      query: "fix",
      exactBase: 0,
      prefixBase: 10,
      boundaryBase: 20,
      includesBase: 30,
      boundaryMarkers: ["-"],
    });

    expect(boundaryScore).not.toBeNull();
    expect(containsScore).not.toBeNull();
    expect(boundaryScore!).toBeLessThan(containsScore!);
  });

  it("prefers the earliest boundary over an earlier substring, regardless of marker order", () => {
    expect(
      scoreQueryMatch({
        value: "xyab::ab/ab",
        query: "ab",
        exactBase: 0,
        boundaryBase: 20,
        includesBase: 30,
        boundaryMarkers: ["/", "::"],
      }),
    ).toBe(41);
  });

  it("finds overlapping boundaries when prefix matching is disabled", () => {
    expect(
      scoreQueryMatch({
        value: "aaa",
        query: "aa",
        exactBase: 0,
        boundaryBase: 20,
        boundaryMarkers: ["a"],
      }),
    ).toBe(23);
  });

  it("falls through to fuzzy scoring when no literal match exists", () => {
    expect(
      scoreQueryMatch({
        value: "gh-fix-ci",
        query: "gfc",
        exactBase: 0,
        boundaryBase: 20,
        includesBase: 30,
        fuzzyBase: 100,
      }),
    ).toBe(126);
  });
});

describe("scoreSubsequenceMatch", () => {
  it("scores tighter subsequences ahead of looser ones", () => {
    const compact = scoreSubsequenceMatch("ghfixci", "gfc");
    const spread = scoreSubsequenceMatch("github-fix-ci", "gfc");

    expect(compact).not.toBeNull();
    expect(spread).not.toBeNull();
    expect(compact!).toBeLessThan(spread!);
  });

  it("uses the first greedy match and counts gaps and positions in UTF-16 units", () => {
    expect(scoreSubsequenceMatch("zzabac", "ac")).toBe(16);
    expect(scoreSubsequenceMatch("é🚀/x", "🚀x")).toBe(8);
    expect(scoreSubsequenceMatch("ab" + "x".repeat(100), "ab")).toBe(64);
  });

  it("keeps greedy scores for long gaps and individual surrogate code units", () => {
    const input = "p" + "x".repeat(180) + "r" + "x".repeat(70) + "q";
    expect(scoreSubsequenceMatch(input, "prq")).toBe(1064);
    expect(scoreSubsequenceMatch(input, "prz")).toBeNull();
    expect(scoreSubsequenceMatch("\uD800abc\uDC00", "\uD800\uDC00")).toBe(15);
  });

  it("handles empty, equal, too-long and incomplete subsequences", () => {
    expect(scoreSubsequenceMatch("abc", "")).toBe(0);
    expect(scoreSubsequenceMatch("abc", "abc")).toBe(0);
    expect(scoreSubsequenceMatch("abc", "abcd")).toBeNull();
    expect(scoreSubsequenceMatch("aba", "aa")).toBe(5);
    expect(scoreSubsequenceMatch("abc", "aa")).toBeNull();
  });
});

describe("insertRankedSearchResult", () => {
  it("keeps the best-ranked candidates within the limit", () => {
    const ranked = [
      { item: "b", score: 20, tieBreaker: "b" },
      { item: "d", score: 40, tieBreaker: "d" },
    ];

    insertRankedSearchResult(ranked, { item: "a", score: 10, tieBreaker: "a" }, 2);
    insertRankedSearchResult(ranked, { item: "c", score: 30, tieBreaker: "c" }, 2);

    expect(ranked.map((entry) => entry.item)).toEqual(["a", "b"]);
    expect(compareRankedSearchResults(ranked[0]!, ranked[1]!)).toBeLessThan(0);
  });
});
