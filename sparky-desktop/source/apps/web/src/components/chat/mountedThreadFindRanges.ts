import { collectThreadFindRanges } from "./threadFind.logic";

const MESSAGE_SELECTOR = "[data-message-id]";

/** One cache for a mounted viewport and query. Never retain rows that have been released. */
export function createMountedThreadFindRangeCache(viewport: Element, query: string) {
  const rangeByRow = new WeakMap<Element, ReadonlyArray<Range>>();

  return {
    read(row: Element): ReadonlyArray<Range> {
      const cached = rangeByRow.get(row);
      if (cached !== undefined) return cached;
      const ranges = collectThreadFindRanges(row, query);
      rangeByRow.set(row, ranges);
      return ranges;
    },
    invalidate(records: ReadonlyArray<MutationRecord>): void {
      for (const record of records) {
        // Mutations can occur within nested content. Invalidate every containing
        // message, since each participates in the same text-node range walk.
        let ancestor =
          record.target.nodeType === 1 ? (record.target as Element) : record.target.parentElement;
        while (ancestor !== null) {
          const row = ancestor.closest(MESSAGE_SELECTOR);
          if (row === null || !viewport.contains(row)) break;
          rangeByRow.delete(row);
          ancestor = row.parentElement;
        }

        for (const node of record.addedNodes) {
          if (node.nodeType !== 1) continue;
          // A detached row can be changed while not observed. Also, existing live
          // DOM Ranges can be retargeted when a row is removed and reinserted.
          const element = node as Element;
          rangeByRow.delete(element);
          for (const row of element.querySelectorAll(MESSAGE_SELECTOR)) rangeByRow.delete(row);
        }
      }
    },
  };
}
