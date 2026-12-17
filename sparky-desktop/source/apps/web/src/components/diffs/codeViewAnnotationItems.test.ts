import { parsePatchFiles } from "@pierre/diffs";
import { buildDiffReviewComment, type ReviewCommentContext } from "~/reviewCommentContext";
import { describe, expect, it } from "vite-plus/test";

import {
  applyCodeViewAnnotationDraft,
  buildPersistedDiffAnnotationItems,
  type AnnotatableDiffFile,
  type DiffAnnotationDraft,
} from "./codeViewAnnotationItems";

const source = [
  "diff --git a/src/a.ts b/src/a.ts",
  "--- a/src/a.ts",
  "+++ b/src/a.ts",
  "@@ -1,4 +1,4 @@",
  " first",
  "-before",
  "+after",
  " third",
  " fourth",
].join("\n");
const fileDiff = parsePatchFiles(source, "annotation-test")[0]!.files[0]!;
const files: AnnotatableDiffFile[] = [
  { fileDiff, filePath: "src/a.ts", fileKey: "a", collapsed: false },
  { fileDiff, filePath: "src/b.ts", fileKey: "b", collapsed: true },
];

function comment(id: string, filePath: string, sectionId = "active"): ReviewCommentContext {
  return buildDiffReviewComment({
    id,
    sectionId,
    sectionTitle: "Review",
    filePath,
    fileDiff,
    range: { start: 2, end: 2, side: "additions" },
    text: id,
  })!;
}

describe("review annotation projections", () => {
  it("preserves annotation stacks and ignores unrelated sections, file paths and fences", () => {
    const projected = buildPersistedDiffAnnotationItems(
      files,
      [
        comment("first", "src/a.ts"),
        comment("otherSection", "src/a.ts", "inactive"),
        { ...comment("otherFormat", "src/a.ts"), fenceLanguage: "markdown" },
        comment("second", "src/a.ts"),
        comment("differentFile", "src/b.ts"),
        comment("missing", "src/c.ts"),
      ],
      "active",
    );
    expect(projected[0]!.annotations).toHaveLength(1);
    expect(projected[0]!.annotations![0]!.metadata.entries.map((entry) => entry.id)).toEqual([
      "first",
      "second",
    ]);
    expect(projected[1]!.annotations![0]!.metadata.entries[0]!.id).toBe("differentFile");
    expect(projected[1]!.collapsed).toBe(true);
    expect(projected[0]!.fileDiff).toBe(fileDiff);
  });

  it("updates only the draft file and restores the original list when cancelled", () => {
    const persisted = buildPersistedDiffAnnotationItems(
      files,
      [comment("first", "src/a.ts")],
      "active",
    );
    const draft: DiffAnnotationDraft = {
      fileKey: "a",
      annotation: {
        side: "additions",
        lineNumber: 3,
        metadata: {
          entries: [
            { id: "draft", kind: "draft", range: { start: 3, end: 3 }, rangeLabel: "3", text: "" },
          ],
        },
      },
    };
    const items = applyCodeViewAnnotationDraft(persisted, draft);
    expect(items[1]).toBe(persisted[1]);
    expect(items[0]).not.toBe(persisted[0]);
    expect(items[0]!.annotations).toEqual([persisted[0]!.annotations![0], draft.annotation]);
    expect(items[0]!.version).not.toBe(persisted[0]!.version);
    expect(applyCodeViewAnnotationDraft(persisted, null)).toBe(persisted);
  });
});
