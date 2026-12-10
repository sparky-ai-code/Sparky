export interface ThreadFindOccurrence {
  readonly start: number;
  readonly end: number;
}

export interface ThreadFindMatch {
  readonly messageId: string;
  /** Zero-based index of this occurrence within its message. */
  readonly occurrence: number;
}

export interface ThreadFindActive {
  readonly messageId: string;
  readonly occurrence: number;
}

interface ThreadFindEntryLike {
  readonly kind: string;
  readonly message?: { readonly id: string; readonly text: string } | undefined;
}

/**
 * Case-insensitive, non-overlapping occurrences of `query` in `text`.
 * Returns an empty list for an empty query.
 */
export function findThreadFindOccurrences(
  text: string,
  query: string,
): ReadonlyArray<ThreadFindOccurrence> {
  if (query.length === 0 || text.length === 0) return [];
  const haystack = text.toLowerCase();
  const needle = query.toLowerCase();
  const occurrences: ThreadFindOccurrence[] = [];
  let from = 0;
  while (from <= haystack.length) {
    const start = haystack.indexOf(needle, from);
    if (start === -1) break;
    occurrences.push({ start, end: start + needle.length });
    from = start + needle.length;
  }
  return occurrences;
}

/**
 * Flattens the timeline into one match per occurrence, in display order.
 * Only user and assistant messages are searched.
 */
export function findThreadFindMatches(
  entries: ReadonlyArray<ThreadFindEntryLike>,
  query: string,
): ReadonlyArray<ThreadFindMatch> {
  if (query.trim().length === 0) return [];
  const matches: ThreadFindMatch[] = [];
  for (const entry of entries) {
    if (entry.kind !== "message" || !entry.message) continue;
    const count = findThreadFindOccurrences(entry.message.text, query).length;
    for (let occurrence = 0; occurrence < count; occurrence += 1) {
      matches.push({ messageId: entry.message.id, occurrence });
    }
  }
  return matches;
}

/** Wraps around at both ends. Returns -1 when there are no matches. */
export function stepThreadFindIndex(
  current: number,
  count: number,
  direction: "next" | "previous",
): number {
  if (count <= 0) return -1;
  const base = current < 0 || current >= count ? 0 : current;
  if (direction === "next") return (base + 1) % count;
  return (base - 1 + count) % count;
}

export function formatThreadFindCounter(index: number, count: number, query: string): string {
  if (query.trim().length === 0) return "";
  if (count === 0) return "No results";
  return `${index + 1} of ${count}`;
}

/**
 * Text-node ranges inside `root` whose concatenated text matches `query`.
 * Used to highlight the rendered DOM, which can differ from the raw message
 * text (markdown syntax is stripped), so callers must tolerate a mismatch.
 */
export function collectThreadFindRanges(root: Element, query: string): Range[] {
  if (query.trim().length === 0) return [];
  const textNodes: Text[] = [];
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    if (node instanceof Text && node.data.length > 0) textNodes.push(node);
    node = walker.nextNode();
  }

  const fullText = textNodes.map((textNode) => textNode.data).join("");
  const occurrences = findThreadFindOccurrences(fullText, query);
  if (occurrences.length === 0) return [];

  const ranges: Range[] = [];
  let nodeStart = 0;
  let nodeIndex = 0;
  for (const occurrence of occurrences) {
    while (
      nodeIndex < textNodes.length &&
      nodeStart + (textNodes[nodeIndex]?.data.length ?? 0) <= occurrence.start
    ) {
      nodeStart += textNodes[nodeIndex]?.data.length ?? 0;
      nodeIndex += 1;
    }
    const startNode = textNodes[nodeIndex];
    if (!startNode) break;

    const range = root.ownerDocument.createRange();
    range.setStart(startNode, occurrence.start - nodeStart);

    let endNodeIndex = nodeIndex;
    let endNodeStart = nodeStart;
    while (
      endNodeIndex < textNodes.length &&
      endNodeStart + (textNodes[endNodeIndex]?.data.length ?? 0) < occurrence.end
    ) {
      endNodeStart += textNodes[endNodeIndex]?.data.length ?? 0;
      endNodeIndex += 1;
    }
    const endNode = textNodes[endNodeIndex];
    if (!endNode) break;
    range.setEnd(endNode, occurrence.end - endNodeStart);
    ranges.push(range);
  }
  return ranges;
}

interface HighlightRegistryLike {
  set(name: string, highlight: unknown): unknown;
  delete(name: string): boolean;
}

/**
 * Paints matches via the CSS Custom Highlight API. Silently does nothing where
 * the API is unavailable, so the bar still scrolls and counts.
 */
export function applyThreadFindHighlights(allRanges: Range[], activeRange: Range | null): void {
  const registry = (globalThis.CSS as unknown as { highlights?: HighlightRegistryLike } | undefined)
    ?.highlights;
  const HighlightCtor = (
    globalThis as unknown as { Highlight?: new (...ranges: Range[]) => unknown }
  ).Highlight;
  if (!registry || !HighlightCtor) return;

  if (allRanges.length === 0) {
    registry.delete("thread-find");
  } else {
    registry.set("thread-find", new HighlightCtor(...allRanges));
  }

  if (activeRange) {
    registry.set("thread-find-active", new HighlightCtor(activeRange));
  } else {
    registry.delete("thread-find-active");
  }
}
