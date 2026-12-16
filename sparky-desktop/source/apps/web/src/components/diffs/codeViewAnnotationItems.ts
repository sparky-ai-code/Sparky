import type {
  AnnotationSide,
  CodeViewDiffItem,
  DiffLineAnnotation,
  FileDiffMetadata,
  SelectedLineRange,
} from "@pierre/diffs";

import { fnv1a32 } from "~/lib/diffRendering";
import { restoreDiffReviewCommentRange, type ReviewCommentContext } from "~/reviewCommentContext";

interface DiffCommentAnnotationEntry {
  id: string;
  kind: "draft" | "comment";
  range: SelectedLineRange;
  rangeLabel: string;
  text: string;
}

export interface DiffCommentAnnotationGroup {
  entries: DiffCommentAnnotationEntry[];
}

export type DiffCommentLineAnnotation = DiffLineAnnotation<DiffCommentAnnotationGroup>;

export interface AnnotatableDiffFile {
  readonly fileDiff: FileDiffMetadata;
  readonly filePath: string;
  readonly fileKey: string;
  readonly collapsed: boolean;
}

export interface DiffAnnotationDraft {
  readonly fileKey: string;
  readonly annotation: DiffCommentLineAnnotation;
}

export function annotationSide(range: SelectedLineRange): AnnotationSide {
  return (range.endSide ?? range.side) === "deletions" ? "deletions" : "additions";
}

function appendAnnotationEntry(
  annotations: ReadonlyArray<DiffCommentLineAnnotation>,
  range: SelectedLineRange,
  entry: DiffCommentAnnotationEntry,
): DiffCommentLineAnnotation[] {
  const side = annotationSide(range);
  const annotationIndex = annotations.findIndex(
    (annotation) => annotation.side === side && annotation.lineNumber === range.end,
  );
  if (annotationIndex < 0) {
    return [
      ...annotations,
      {
        side,
        lineNumber: range.end,
        metadata: { entries: [entry] },
      },
    ];
  }
  return annotations.map((annotation, index) =>
    index === annotationIndex
      ? {
          ...annotation,
          metadata: { entries: [...annotation.metadata.entries, entry] },
        }
      : annotation,
  );
}

const EMPTY_EXPANDED_VERSION = fnv1a32("0:");
const EMPTY_COLLAPSED_VERSION = fnv1a32("1:");

function annotationVersion(
  collapsed: boolean,
  annotations: readonly DiffCommentLineAnnotation[],
): number {
  if (annotations.length === 0) {
    return collapsed ? EMPTY_COLLAPSED_VERSION : EMPTY_EXPANDED_VERSION;
  }
  return fnv1a32(
    `${collapsed ? "1" : "0"}:${annotations
      .flatMap((annotation) =>
        annotation.metadata.entries.map((entry) => `${entry.id}:${entry.rangeLabel}:${entry.text}`),
      )
      .join(":")}`,
  );
}

export function buildPersistedDiffAnnotationItems(
  files: readonly AnnotatableDiffFile[],
  reviewComments: readonly ReviewCommentContext[],
  sectionId: string,
): CodeViewDiffItem<DiffCommentAnnotationGroup>[] {
  let byPath: Map<string, ReviewCommentContext[]> | undefined;
  for (const comment of reviewComments) {
    if (comment.sectionId !== sectionId || (comment.fenceLanguage ?? "diff") !== "diff") continue;
    const pathIndex = (byPath ??= new Map());
    const fileComments = pathIndex.get(comment.filePath);
    if (fileComments) fileComments.push(comment);
    else pathIndex.set(comment.filePath, [comment]);
  }

  return files.map(({ fileDiff, filePath, fileKey, collapsed }) => {
    let annotations: DiffCommentLineAnnotation[] = [];
    const fileComments = byPath?.get(filePath);
    if (fileComments) {
      for (const comment of fileComments) {
        const range = restoreDiffReviewCommentRange(fileDiff, comment);
        if (!range) continue;
        annotations = appendAnnotationEntry(annotations, range, {
          id: comment.id,
          kind: "comment",
          range,
          rangeLabel: comment.rangeLabel,
          text: comment.text,
        });
      }
    }
    return {
      id: fileKey,
      type: "diff",
      fileDiff,
      annotations,
      collapsed,
      version: annotationVersion(collapsed, annotations),
    };
  });
}

export function applyCodeViewAnnotationDraft(
  items: CodeViewDiffItem<DiffCommentAnnotationGroup>[],
  draft: DiffAnnotationDraft | null,
): CodeViewDiffItem<DiffCommentAnnotationGroup>[] {
  if (!draft) return items;
  return items.map((item) => {
    if (item.id !== draft.fileKey) return item;
    const annotations = [...(item.annotations ?? []), draft.annotation];
    return {
      ...item,
      annotations,
      version: annotationVersion(item.collapsed === true, annotations),
    };
  });
}
