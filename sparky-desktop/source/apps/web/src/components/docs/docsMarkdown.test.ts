import { describe, expect, it } from "vite-plus/test";

import {
  applyDocsFormat,
  createDocsUpdatedAtFormatter,
  insertDocsImage,
} from "./docsMarkdown";

describe("applyDocsFormat", () => {
  it("wraps the selected text and keeps the selection on the wrapped text", () => {
    expect(applyDocsFormat("hello world", { start: 6, end: 11 }, "bold")).toEqual({
      value: "hello **world**",
      selection: { start: 8, end: 13 },
    });
  });

  it("inserts placeholder text when an inline format has no selection", () => {
    expect(applyDocsFormat("", { start: 0, end: 0 }, "italic")).toEqual({
      value: "*text*",
      selection: { start: 1, end: 5 },
    });
  });

  it("prefixes the line at the cursor for headings", () => {
    expect(applyDocsFormat("one\ntwo", { start: 5, end: 5 }, "heading2")).toEqual({
      value: "one\n## two",
      selection: { start: 4, end: 10 },
    });
  });

  it("numbers every selected line for ordered lists", () => {
    expect(applyDocsFormat("a\nb", { start: 0, end: 3 }, "orderedList").value).toBe("1. a\n2. b");
  });

  it("starts a table on its own paragraph after existing text", () => {
    const result = applyDocsFormat("Intro", { start: 5, end: 5 }, "table");
    expect(result.value).toBe(
      "Intro\n\n| Column | Column |\n| --- | --- |\n|  |  |",
    );
  });
});

describe("insertDocsImage", () => {
  it("embeds the data URL as a Markdown image and falls back to a default alt text", () => {
    expect(
      insertDocsImage("", { start: 0, end: 0 }, "   ", "data:image/png;base64,AAAA").value,
    ).toBe("![image](data:image/png;base64,AAAA)");
  });

  it("removes brackets and line breaks from alt text so the Markdown stays valid", () => {
    const { value } = insertDocsImage("", { start: 0, end: 0 }, "[chart]\nq3", "data:image/png;base64,AA");
    expect(value).not.toMatch(/\[chart\]/);
    expect(value).not.toContain("\n");
    expect(value.endsWith("(data:image/png;base64,AA)")).toBe(true);
  });
});

describe("createDocsUpdatedAtFormatter", () => {
  it("hides invalid update dates", () => {
    const label = createDocsUpdatedAtFormatter(new Date());
    expect(label("not-a-date")).toBe("");
  });

  it("preserves the local time/date presentation when alternating between the two", () => {
    const now = new Date(2026, 4, 15, 12, 30);
    const morning = new Date(2026, 4, 15, 9, 15);
    const yesterday = new Date(2026, 4, 14, 23, 59);
    const tonight = new Date(2026, 4, 15, 23, 59);
    const midnight = new Date(2026, 4, 16);
    const timeOptions = { hour: "numeric", minute: "2-digit" } as const;
    const dateOptions = { month: "short", day: "numeric", year: "numeric" } as const;
    const label = createDocsUpdatedAtFormatter(now);
    expect(label(morning.toISOString())).toBe(morning.toLocaleTimeString(undefined, timeOptions));
    expect(label(yesterday.toISOString())).toBe(yesterday.toLocaleDateString(undefined, dateOptions));
    expect(label(tonight.toISOString())).toBe(tonight.toLocaleTimeString(undefined, timeOptions));
    expect(label(midnight.toISOString())).toBe(midnight.toLocaleDateString(undefined, dateOptions));
  });
});
