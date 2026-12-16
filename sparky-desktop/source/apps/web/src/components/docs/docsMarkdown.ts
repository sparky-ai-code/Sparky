/** Toolbar actions for the Markdown source editor. Each returns a new value and selection. */
export type DocsFormatAction =
  | "heading1"
  | "heading2"
  | "heading3"
  | "bold"
  | "italic"
  | "code"
  | "bulletList"
  | "orderedList"
  | "quote"
  | "table"
  | "divider";

export interface DocsSelection {
  readonly start: number;
  readonly end: number;
}

export interface DocsEditResult {
  readonly value: string;
  readonly selection: DocsSelection;
}

const LINE_PREFIX: Partial<Record<DocsFormatAction, string>> = {
  heading1: "# ",
  heading2: "## ",
  heading3: "### ",
  bulletList: "- ",
  quote: "> ",
};

const INLINE_WRAPPER: Partial<Record<DocsFormatAction, readonly [string, string]>> = {
  bold: ["**", "**"],
  italic: ["*", "*"],
  code: ["`", "`"],
};

const PLACEHOLDER_TEXT = "text";
const TABLE_BLOCK = "| Column | Column |\n| --- | --- |\n|  |  |";
const DIVIDER_BLOCK = "---";

function normalizeSelection(value: string, selection: DocsSelection): DocsSelection {
  const clamp = (index: number) => Math.min(Math.max(index, 0), value.length);
  const start = clamp(Math.min(selection.start, selection.end));
  const end = clamp(Math.max(selection.start, selection.end));
  return { start, end };
}

function lineStartOf(value: string, index: number): number {
  return value.lastIndexOf("\n", index - 1) + 1;
}

function lineEndOf(value: string, index: number): number {
  const next = value.indexOf("\n", index);
  return next === -1 ? value.length : next;
}

/**
 * Inserts a standalone Markdown block at the cursor. The block starts on its own line and is
 * followed by a blank line so the next paragraph never merges into it.
 */
function insertBlock(value: string, selection: DocsSelection, block: string): DocsEditResult {
  const { start, end } = normalizeSelection(value, selection);
  const before = value.slice(0, start);
  const after = value.slice(end);
  const leading = before.length === 0 || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const trailing = after.length === 0 || after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  const insertion = leading + block + trailing;
  const cursor = before.length + leading.length + block.length;
  return {
    value: before + insertion + after,
    selection: { start: cursor, end: cursor },
  };
}

export function applyDocsFormat(
  value: string,
  selection: DocsSelection,
  action: DocsFormatAction,
): DocsEditResult {
  const { start, end } = normalizeSelection(value, selection);

  const wrapper = INLINE_WRAPPER[action];
  if (wrapper) {
    const [open, close] = wrapper;
    const selected = value.slice(start, end) || PLACEHOLDER_TEXT;
    return {
      value: value.slice(0, start) + open + selected + close + value.slice(end),
      selection: { start: start + open.length, end: start + open.length + selected.length },
    };
  }

  if (action === "table") {
    return insertBlock(value, { start, end }, TABLE_BLOCK);
  }

  if (action === "divider") {
    return insertBlock(value, { start, end }, DIVIDER_BLOCK);
  }

  // Line-based actions prefix every line the selection touches, numbering ordered lists in order.
  const blockStart = lineStartOf(value, start);
  const blockEnd = lineEndOf(value, end);
  const lines = value.slice(blockStart, blockEnd).split("\n");
  const prefixed = lines.map((line, index) => {
    if (action === "orderedList") return `${index + 1}. ${line}`;
    const prefix = LINE_PREFIX[action] ?? "";
    return prefix + line;
  });
  const replacement = prefixed.join("\n");
  const nextValue = value.slice(0, blockStart) + replacement + value.slice(blockEnd);
  return {
    value: nextValue,
    selection: { start: blockStart, end: blockStart + replacement.length },
  };
}

/** Inserts an image as a Markdown data URL, so the document stays one self-contained file. */
export function insertDocsImage(
  value: string,
  selection: DocsSelection,
  altText: string,
  dataUrl: string,
): DocsEditResult {
  const alt = altText.replace(/[[\]\n]/g, " ").trim() || "image";
  return insertBlock(value, selection, `![${alt}](${dataUrl})`);
}

/** Reuse formatters within one Documents list render, not across timezone changes. */
export function createDocsUpdatedAtFormatter(now: Date): (iso: string) => string {
  const today = now.toDateString();
  let timeFormatter: Intl.DateTimeFormat | undefined;
  let dateFormatter: Intl.DateTimeFormat | undefined;
  return (iso) => {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    if (date.toDateString() === today) {
      timeFormatter ??= new Intl.DateTimeFormat(undefined, {
        hour: "numeric",
        minute: "2-digit",
      });
      return timeFormatter.format(date);
    }
    dateFormatter ??= new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    return dateFormatter.format(date);
  };
}
