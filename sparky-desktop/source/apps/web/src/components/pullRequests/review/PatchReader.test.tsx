import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { PatchReader } from "./PatchReader.tsx";
import { indexPatch, pinPatch } from "./patchIndex.ts";
import {
  clearReadingSessions,
  rememberReading,
  resumeReading,
  toggleHunk,
} from "./readingSession.ts";

const unit = (path: string, content: string) =>
  `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-old\n+${content}\n`;
const first = unit("src/chart.ts", "focused-text") + "@@ -42 +42 @@\n-previous\n+second-text\n";
const second = unit("src/chart.test.ts", "not-yet-rendered");
const diff = first + second;
const props = {
  account: "owner",
  pullRequest: "example/solar#1",
  baseSha: "1".repeat(40),
  headSha: "2".repeat(40),
  changedFiles: 2,
  diff,
};
const initial = {
  scope: JSON.stringify([props.account, props.pullRequest]),
  base: props.baseSha,
  head: props.headSha,
  diff,
};
afterEach(clearReadingSessions);

describe("PR code view", () => {
  it("renders a single hunk on entry with an explicit path back to the full diff", () => {
    const html = renderToStaticMarkup(<PatchReader {...props} />);
    expect(html).toContain("focused-text");
    expect(html).not.toContain("second-text");
    expect(html).not.toContain("not-yet-rendered");
    expect(html).toContain("Find changed files");
    expect(html).toContain("Full diff");
    expect(html).toContain("Next unread");
    expect(html).toContain("Reading never stages code or approves a PR.");
  });
  it("restores the exact second hunk with partial file progress and no implicit mark", () => {
    rememberReading({ ...toggleHunk(resumeReading(initial), 0), hunk: 1 });
    const html = renderToStaticMarkup(<PatchReader {...props} />);
    expect(html).toContain("second-text");
    expect(html).not.toContain("focused-text");
    expect(html).toContain("1/2 read");
    expect(html).toContain("Mark read");
    expect(html).not.toContain("Mark unread");
  });
  it("falls back to raw available code when GitHub reported additional files", () => {
    const html = renderToStaticMarkup(<PatchReader {...props} changedFiles={3} />);
    expect(html).toContain("incomplete file list");
    expect(html).toContain("not-yet-rendered");
    expect(html).not.toContain("Mark read");
    expect(html).not.toContain("Pin for comparison");
  });
  it("loads the index in bounded pages without discarding later matches", () => {
    const rows = Array.from({ length: 65 }, (_, i) => unit(`path${i}.ts`, `code${i}`));
    const html = renderToStaticMarkup(
      <PatchReader {...props} diff={rows.join("")} changedFiles={rows.length} />,
    );
    expect(html).toContain("path39.ts");
    expect(html).not.toContain("path40.ts");
    expect(html).toContain("Show more files");
    expect(html).toContain("65 files");
  });
  it("warns about base changes and absent paths without migrating prior read marks", () => {
    const pin = pinPatch(indexPatch(diff), initial.base, initial.head);
    rememberReading({ ...toggleHunk(resumeReading(initial), 0), pin });
    const html = renderToStaticMarkup(
      <PatchReader {...props} diff={first} changedFiles={1} baseSha={"3".repeat(40)} />,
    );
    expect(html).toContain("0 of 2 text hunks read");
    expect(html).toContain("Base changed");
    expect(html).toContain("Same patch");
    expect(html).toContain("src/chart.test.ts");
    expect(html).toContain("Show only new, edited or uncertain files");
  });
  it("requires manual inspection instead of treating binary-only work as read", () => {
    const binary =
      "diff --git a/chart.png b/chart.png\nBinary files a/chart.png and b/chart.png differ\n";
    const html = renderToStaticMarkup(<PatchReader {...props} diff={binary} changedFiles={1} />);
    expect(html).toContain("Inspect this file manually.");
    expect(html).toContain("Binary files");
    expect(html).not.toContain("Mark read");
  });
  it("renders code and paths as literal text rather than interactive HTML", () => {
    const html = renderToStaticMarkup(
      <PatchReader {...props} diff={unit("<h1>.tsx", "<h2>test</h2>")} changedFiles={1} />,
    );
    expect(html).toContain("&lt;h1&gt;");
    expect(html).toContain("&lt;h2&gt;test&lt;/h2&gt;");
    expect(html).not.toContain("<h2>");
  });

  it("offers an unchecked-file filter without claiming an AI result", () => {
    const binary =
      "diff --git a/chart.png b/chart.png\nBinary files a/chart.png and b/chart.png differ\n";
    const html = renderToStaticMarkup(<PatchReader {...props} diff={first + binary} />);
    expect(html).toContain("Only files without a verified inline target (1)");
    expect(html).toContain("Binary file");
    expect(html).toContain("eligibility, not whether a review ran");
    expect(html).toContain("0 of 2 text hunks read");
  });
});
