import { $isElementNode, type ElementNode, type LexicalNode } from "lexical";

type MeasureNode = (node: LexicalNode) => number;

/** The cursor can be near the front of a large paste. Don't materialize later siblings. */
export function $getComposerLengthBeforeNode(node: LexicalNode, measure: MeasureNode): number {
  let length = 0;
  let current = node;
  for (;;) {
    const parent = current.getParent();
    if (!$isElementNode(parent)) return length;
    for (
      let preceding = current.getPreviousSibling();
      preceding !== null;
      preceding = preceding.getPreviousSibling()
    ) {
      length += measure(preceding);
    }
    current = parent;
  }
}

export function $getComposerChildPrefixLength(
  node: ElementNode,
  offset: number,
  measure: MeasureNode,
): number {
  const count = Math.max(0, Math.min(offset, node.getChildrenSize()));
  if (!(count > 0)) return 0;
  let length = 0;
  let child = node.getFirstChild();
  for (let index = 0; index < count && child !== null; index += 1) {
    length += measure(child);
    child = child.getNextSibling();
  }
  return length;
}
