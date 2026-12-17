import { describe, expect, it } from "vite-plus/test";
import {
  $createLineBreakNode,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  createEditor,
  type LexicalNode,
} from "lexical";

import {
  $getComposerChildPrefixLength,
  $getComposerLengthBeforeNode,
} from "./composerLexicalPrefix";

const measure = (node: LexicalNode): number =>
  $isElementNode(node)
    ? node.getChildren().reduce((sum, child) => sum + measure(child), 0)
    : node.getTextContentSize();

describe("Lexical composer prefix lengths", () => {
  it("counts preceding siblings at every level without counting the cursor node or later siblings", () => {
    const editor = createEditor();
    editor.update(
      () => {
        const root = $getRoot();
        const before = $createParagraphNode().append($createTextNode("first"));
        const text = $createTextNode("😀 middle");
        const body = $createParagraphNode().append(
          $createTextNode("left"),
          $createLineBreakNode(),
          text,
          $createLineBreakNode(),
          $createTextNode("right"),
        );
        root.append(before, body, $createParagraphNode().append($createTextNode("last")));
        expect($getComposerLengthBeforeNode(root, measure)).toBe(0);
        expect($getComposerLengthBeforeNode(body, measure)).toBe(5);
        expect($getComposerLengthBeforeNode(text, measure)).toBe(10);
        expect($getComposerLengthBeforeNode(body.getLastChild()!, measure)).toBe(20);
      },
      { discrete: true },
    );
  });

  it("uses only the clamped child prefix, even for collapsed inline-token lengths", () => {
    const editor = createEditor();
    editor.update(
      () => {
        const root = $getRoot();
        const token = $createTextNode("@file-with-emoji-😀.ts").setMode("token");
        const body = $createParagraphNode().append(
          $createLineBreakNode(),
          token,
          $createTextNode("end"),
        );
        root.append(body);
        const measureCollapsed = (node: LexicalNode) => (node.is(token) ? 1 : measure(node));
        expect($getComposerChildPrefixLength(body, -1, measure)).toBe(0);
        expect($getComposerChildPrefixLength(body, Number.NaN, measure)).toBe(0);
        expect($getComposerChildPrefixLength(body, 0, measure)).toBe(0);
        expect($getComposerChildPrefixLength(body, 1, measure)).toBe(1);
        expect($getComposerChildPrefixLength(body, 2, measureCollapsed)).toBe(2);
        expect($getComposerChildPrefixLength(body, 2, measure)).toBe(
          1 + token.getTextContentSize(),
        );
        expect($getComposerChildPrefixLength(body, 2.5, measureCollapsed)).toBe(5);
        expect($getComposerChildPrefixLength(body, 100, measureCollapsed)).toBe(5);
        expect($getComposerChildPrefixLength(body, Infinity, measureCollapsed)).toBe(5);
      },
      { discrete: true },
    );
  });
});
