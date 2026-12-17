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
  readonly message?:
    | { readonly id: string; readonly text: string; readonly role?: string | undefined }
    | undefined;
}

const NON_ASCII = /[\u0080-\uffff]/;

function foldThreadFindTextOnly(source: string): string {
  if (!NON_ASCII.test(source)) return source.toLowerCase();

  // Lowercase by code point to keep matching identical to the offset-mapped
  // path, including context-sensitive lowercase characters like Greek sigma.
  let text = "";
  for (const char of source) text += char.toLowerCase();
  return text;
}

interface FoldedThreadFindText {
  /** Lowercased text, one code unit per entry in the offset maps below. */
  readonly text: string;
  /** Source UTF-16 offset where the source character producing each unit starts. */
  readonly sourceStart: ReadonlyArray<number>;
  /** Source UTF-16 offset where the source character producing each unit ends. */
  readonly sourceEnd: ReadonlyArray<number>;
}

/**
 * Lowercases per code point and records where each output code unit came from
 * in the source. Lowercasing can change length (for example `İ` becomes two
 * code units), so match offsets must be mapped back to the source text.
 */
function foldThreadFindText(source: string): FoldedThreadFindText {
  let text = "";
  const sourceStart: number[] = [];
  const sourceEnd: number[] = [];
  let offset = 0;
  for (const char of source) {
    const lower = char.toLowerCase();
    const end = offset + char.length;
    text += lower;
    for (let unit = 0; unit < lower.length; unit += 1) {
      sourceStart.push(offset);
      sourceEnd.push(end);
    }
    offset = end;
  }
  return { text, sourceStart, sourceEnd };
}

/**
 * Case-insensitive, non-overlapping occurrences of `query` in `text`.
 * Offsets index into `text`. Returns an empty list for an empty query.
 */
export function findThreadFindOccurrences(
  text: string,
  query: string,
): ReadonlyArray<ThreadFindOccurrence> {
  if (query.length === 0 || text.length === 0) return [];
  const needle = foldThreadFindTextOnly(query);
  const mapped = NON_ASCII.test(text) ? foldThreadFindText(text) : undefined;
  const haystack = mapped?.text ?? text.toLowerCase();
  const occurrences: ThreadFindOccurrence[] = [];
  let from = 0;
  while (true) {
    const hit = haystack.indexOf(needle, from);
    if (hit === -1) break;
    const end = hit + needle.length;
    occurrences.push({
      start: mapped?.sourceStart[hit] ?? hit,
      end: mapped?.sourceEnd[end - 1] ?? end,
    });
    from = end;
  }
  return occurrences;
}

/**
 * Removes assistant markdown syntax that never renders as text (link and
 * image destinations, autolink brackets), so match counts line up with the
 * text the highlighter paints in the DOM.
 */
export function toThreadFindSearchText(markdown: string): string {
  return markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<((?:https?|mailto):[^>\s]+)>/g, "$1");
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
  const needle = foldThreadFindTextOnly(query);
  const matches: ThreadFindMatch[] = [];
  for (const entry of entries) {
    if (entry.kind !== "message" || !entry.message) continue;
    const searchable =
      entry.message.role === "assistant"
        ? toThreadFindSearchText(entry.message.text)
        : entry.message.text;
    const haystack = foldThreadFindTextOnly(searchable);
    let from = 0;
    for (let occurrence = 0; ; occurrence += 1) {
      const hit = haystack.indexOf(needle, from);
      if (hit === -1) break;
      matches.push({ messageId: entry.message.id, occurrence });
      from = hit + needle.length;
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

interface ThreadFindOwnerHighlights {
  readonly all: ReadonlyArray<Range>;
  readonly active: ReadonlyArray<Range>;
}

/**
 * Highlights are tracked per timeline owner. The CSS registry only holds one
 * `thread-find` entry, so every owner's ranges are combined on each write.
 * Split view mounts two timelines, and each must only replace its own ranges.
 */
const threadFindHighlightsByOwner = new Map<string, ThreadFindOwnerHighlights>();

/** Rewrites the shared CSS highlight entries from every owner's ranges. */
function syncThreadFindRegistry(): void {
  const registry = (globalThis.CSS as unknown as { highlights?: HighlightRegistryLike } | undefined)
    ?.highlights;
  const HighlightCtor = (
    globalThis as unknown as { Highlight?: new (...ranges: Range[]) => unknown }
  ).Highlight;
  if (!registry || !HighlightCtor) return;

  const allRanges: Range[] = [];
  const activeRanges: Range[] = [];
  for (const owner of threadFindHighlightsByOwner.values()) {
    allRanges.push(...owner.all);
    activeRanges.push(...owner.active);
  }

  if (allRanges.length === 0) {
    registry.delete("thread-find");
  } else {
    registry.set("thread-find", new HighlightCtor(...allRanges));
  }

  if (activeRanges.length === 0) {
    registry.delete("thread-find-active");
  } else {
    registry.set("thread-find-active", new HighlightCtor(...activeRanges));
  }
}

/**
 * Paints matches for one timeline via the CSS Custom Highlight API. `owner`
 * identifies the timeline so other timelines' highlights are left alone.
 * Silently does nothing where the API is unavailable, so the bar still
 * scrolls and counts.
 */
export function applyThreadFindHighlights(
  owner: string,
  allRanges: Range[],
  activeRange: Range | null,
): void {
  if (allRanges.length === 0 && activeRange === null) {
    threadFindHighlightsByOwner.delete(owner);
  } else {
    threadFindHighlightsByOwner.set(owner, {
      all: allRanges,
      active: activeRange ? [activeRange] : [],
    });
  }
  syncThreadFindRegistry();
}

/** Removes only `owner`'s highlights, leaving other timelines' ranges painted. */
export function clearThreadFindHighlights(owner: string): void {
  threadFindHighlightsByOwner.delete(owner);
  syncThreadFindRegistry();
}

/**
 * Scrolls the nearest scrollable ancestor just enough to bring `range` into
 * view. Scrolling the range's parent element instead aligns the whole
 * paragraph, which can leave a match near its end below the viewport.
 */
export function revealThreadFindRange(range: Range): void {
  const rect = range.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return;
  const margin = 24;
  let node: HTMLElement | null = range.startContainer.parentElement;
  while (node) {
    const scrollable =
      node.scrollHeight > node.clientHeight &&
      /(auto|scroll)/.test(getComputedStyle(node).overflowY);
    if (scrollable) {
      const box = node.getBoundingClientRect();
      if (rect.top < box.top) {
        node.scrollTop += rect.top - box.top - margin;
      } else if (rect.bottom > box.bottom) {
        node.scrollTop += rect.bottom - box.bottom + margin;
      }
      return;
    }
    node = node.parentElement;
  }
}
