import { describe, expect, it } from "vite-plus/test";

import {
  normalizeProjectLetters,
  projectInitial,
  resolveProjectIcon,
} from "./projectIconHelpers.ts";

describe("projectInitial", () => {
  it("uses the first character, uppercased", () => {
    expect(projectInitial("sparky")).toBe("S");
    expect(projectInitial("  Atlas ")).toBe("A");
  });

  it("falls back to a question mark for an empty name", () => {
    expect(projectInitial("   ")).toBe("?");
  });
});

describe("normalizeProjectLetters", () => {
  it("trims, caps at two characters, and uppercases", () => {
    expect(normalizeProjectLetters("  abc ")).toBe("AB");
    expect(normalizeProjectLetters("x")).toBe("X");
    expect(normalizeProjectLetters("   ")).toBe("");
  });

  it("applies the limit after uppercasing, so case expansion cannot exceed it", () => {
    // "ﬃ" uppercases to "FFI"; the two-character limit must still hold.
    expect(normalizeProjectLetters("ﬃ")).toBe("FF");
    // "ß" uppercases to "SS".
    expect(normalizeProjectLetters("aß")).toBe("AS");
  });
});

describe("resolveProjectIcon", () => {
  it("returns the chosen icon when one is set", () => {
    const icon = { kind: "glyph", name: "star" } as const;
    expect(resolveProjectIcon("Sparky", icon)).toEqual(icon);
  });

  it("falls back to the project initial when no icon is set", () => {
    expect(resolveProjectIcon("Sparky", undefined)).toEqual({ kind: "letters", text: "S" });
  });
});
