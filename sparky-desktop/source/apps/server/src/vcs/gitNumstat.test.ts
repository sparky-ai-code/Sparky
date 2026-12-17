import { describe, expect, it } from "vite-plus/test";

import { addNumstatEntries, type FileStat } from "./gitNumstat.ts";

describe("addNumstatEntries", () => {
  it("accumulates before and after rows in first-seen order", () => {
    const stats = new Map<string, FileStat>();
    addNumstatEntries(
      [
        "4\t1\tone.txt",
        "-\t-\timage.png",
        "2\t1\told.txt => later.md",
        "1\t0\t../old\tnew.ts",
      ].join("\n"),
      stats,
    );
    addNumstatEntries("1\t2\tlater.md\r\n6\t0\tone.txt\n3\t2\twith spaces.ts", stats);
    expect([...stats.values()]).toEqual([
      { path: "one.txt", insertions: 10, deletions: 1 },
      { path: "image.png", insertions: 0, deletions: 0 },
      { path: "later.md", insertions: 3, deletions: 3 },
      { path: "new.ts", insertions: 1, deletions: 0 },
      { path: "with spaces.ts", insertions: 3, deletions: 2 },
    ]);
  });

  it("ignores incomplete rows without reading tabs from the next row", () => {
    const stats = new Map<string, FileStat>();
    const input = [
      "comment without any tabs",
      "1\tincomplete",
      "",
      "3\t2\t  ",
      "7 \t -2  \t path with spaces ",
      "more lines without tabs",
      "8\t5\tfile Ω.txt",
      "trailing without tabs",
    ].join("\n");
    addNumstatEntries(input, stats);
    expect([...stats.values()]).toEqual([
      { path: "path with spaces", insertions: 7, deletions: -2 },
      { path: "file Ω.txt", insertions: 8, deletions: 5 },
    ]);
  });
});
