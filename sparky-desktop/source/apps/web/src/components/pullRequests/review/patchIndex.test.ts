import { describe, expect, it } from "vite-plus/test";

import { comparePatch, findFiles, indexPatch, nextUnread, pinPatch } from "./patchIndex.ts";

const one = "@@ -1 +1 @@\n-first\n+changed\n";
const two = "@@ -8,2 +8,3 @@ function render()\n context\n-old\n+new\n+chart\n";
const path = (name: string) => `diff --git a/${name} b/${name}\n--- a/${name}\n+++ b/${name}\n`;
const chart = path("ui/chart.ts") + one + two;
const test = path("chart test.ts") + one;
const binary = "diff --git a/icon.png b/icon.png\nBinary files a/icon.png and b/icon.png differ\n";
const compare = (a: string, b: string) =>
  comparePatch(
    pinPatch(indexPatch(a), "base1", "head1"),
    pinPatch(indexPatch(b), "base2", "head2"),
  );

describe("pull request file and hunk index", () => {
  it("keeps all original text and separates partially read files from duplicate hunk text", () => {
    const patch = chart + test;
    const index = indexPatch(patch);
    expect(index.files.map((file) => file.raw).join("")).toBe(patch);
    expect(index.hunkCount).toBe(3);
    expect(index.files[0]?.hunks.map((hunk) => hunk.text)).toEqual([one, two]);
    const offset = index.files[0]?.hunks[1]?.offset;
    expect(patch.slice(offset, chart.length)).toBe(two);
    expect(index.files[1]?.first).toBe(2);
    expect(nextUnread(index.files, new Set([0]), 0)).toBe(1);
  });

  it("finds a spaced path without treating search text as a regular expression", () => {
    const index = indexPatch(chart + test);
    expect(findFiles(index, " TEST.").map((file) => file.title)).toEqual(["chart test.ts"]);
    expect(findFiles(index, "[*")).toEqual([]);
  });

  it("wraps next unread only within the visible file subset", () => {
    const index = indexPatch(chart + test);
    const filtered = findFiles(index, "ui/");
    expect(nextUnread(filtered, new Set([1]), 1)).toBe(0);
    expect(nextUnread(filtered, new Set([0, 1]), 1)).toBeUndefined();
    expect(nextUnread(index.files, new Set([0, 1]), 1)).toBe(2);
  });

  it("indexes deletion-only and insertion-only changes without dropping missing-newline metadata", () => {
    const deleted =
      path("a").replace("+++ b/a", "+++ /dev/null") +
      "@@ -1,2 +0,0 @@\n-old\n-last\n\\ No newline at end of file\n";
    const created = path("b").replace("--- a/b", "--- /dev/null") + "@@ -0,0 +1 @@\n+new\n";
    const index = indexPatch(deleted + created);
    expect(index.files.map((file) => file.title)).toEqual(["a", "b"]);
    expect(index.hunkCount).toBe(2);
    expect(index.files[0]?.hunks[0]?.text).toContain("No newline");
  });

  it("does not mistake a diff marker in added source code for a new file", () => {
    const patch =
      path("x.md") + "@@ -0,0 +1,3 @@\n+diff --git a/x b/x\n+@@ -1 +1 @@\n+++ example\n";
    expect(indexPatch(patch)).toMatchObject({ hunkCount: 1, files: [{ title: "x.md" }] });
  });

  it("sends binary and cut-off hunks to raw inspection instead of assigning read marks", () => {
    const incomplete = path("chopped.ts") + "@@ -1,7 +1 @@\n context\n";
    const index = indexPatch(binary + incomplete);
    expect(index.hunkCount).toBe(0);
    expect(index.files.map((file) => file.raw)).toEqual([binary, incomplete]);
    expect(indexPatch("GitHub diff too large").files).toHaveLength(0);
  });

  it("locates one hunk directly among a thousand files", () => {
    const index = indexPatch(
      Array.from({ length: 1_000 }, (_, i) => path(`route/${i}.ts`) + one).join(""),
    );
    expect(findFiles(index, "/943.ts").map((file) => file.first)).toEqual([943]);
  });
});

describe("conservative comparison to a pinned PR range", () => {
  it("recognizes byte-identical text after a reorder while flagging a changed base", () => {
    const diff = compare(chart + test, test + chart);
    expect([...diff.matches].sort()).toEqual(["chart test.ts", "ui/chart.ts"]);
    expect(diff.baseMoved).toBe(true);
  });
  it("keeps whitespace-only edits and shifted hunk headers visible", () => {
    const diff = compare(
      chart + test,
      chart.replace("+new", "+new ") + test.replace("-1 +1", "-7 +7"),
    );
    expect(diff.matches.size).toBe(0);
    expect(diff.uncertain.size).toBe(0);
  });
  it("never filters binary or ambiguous duplicate paths out of a re-review", () => {
    const diff = compare(chart + test + test + binary, chart + chart + test + binary);
    expect([...diff.uncertain].sort()).toEqual(["chart test.ts", "icon.png", "ui/chart.ts"]);
    expect(diff.matches.size).toBe(0);
  });
  it("reports files no longer present and keeps an ambiguous rename visible", () => {
    const rename = chart.replaceAll("a/ui/chart.ts", "a/old.ts");
    const diff = compare(test + chart, rename);
    expect([...diff.absent]).toEqual(["chart test.ts"]);
    expect(diff.uncertain.has("ui/chart.ts")).toBe(true);
  });
  it("does not hide invalidly decoded text or an identical partial hunk", () => {
    const broken = chart.replace("chart\n", "ch\uFFFDt\n");
    const truncated = test.slice(0, -9);
    const diff = compare(broken + truncated, broken + truncated);
    expect(diff.matches.size).toBe(0);
    expect(diff.uncertain.size).toBe(2);
  });
});

describe("inline review eligibility", () => {
  it("explains binary, deletion-only, metadata and cut-off exclusions individually", () => {
    const metadata = "diff --git a/NOTICE b/NOTICE\nold mode 100644\nnew mode 100755\n";
    const deletion = path("trim.ts") + "@@ -1 +0,0 @@\n-removed\n";
    const cut = path("partial") + "@@ -1,2 +1,2 @@\n+still missing\n";
    const index = indexPatch(binary + deletion + metadata + cut);
    expect(index.files.map((file) => file.manualReason)).toEqual([
      "Binary file",
      "No added lines",
      "No text hunks",
      "Incomplete or unsupported hunk",
    ]);
  });
  it("uses Sparky’s actual added-line mapping rather than guessing from file names", () => {
    const generated = path("fixture.generated.ts") + one;
    const unsupported = path("file").replace("+++ b/file", "+++ /dev/null") + one;
    const index = indexPatch(chart + generated + unsupported);
    expect(index.files.map((file) => file.manualReason)).toEqual([
      null,
      null,
      "No supported anchor",
    ]);
  });
});
