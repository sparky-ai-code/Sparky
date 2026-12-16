const FENCE_OPEN = /^\s*(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE = /^\s*(`{3,}|~{3,})\s*$/;

/**
 * Replaces fenced code blocks with a space. A block closes only at a fence made of the
 * same character and at least as many characters as the opening one, so a shorter
 * example fence inside a longer block stays inside it. An unclosed block runs to the end.
 */
function stripFencedBlocks(text: string): string {
  const out: string[] = [];
  let open: { char: string; length: number } | null = null;
  for (const line of text.split("\n")) {
    if (open) {
      const close = FENCE_CLOSE.exec(line)?.[1];
      if (close && close.charAt(0) === open.char && close.length >= open.length) {
        open = null;
      }
      continue;
    }
    const match = FENCE_OPEN.exec(line);
    const fence = match?.[1];
    const info = match?.[2] ?? "";
    // A backtick fence's info string may not contain backticks, so "```x```" is inline code.
    if (fence && !(fence.charAt(0) === "`" && info.includes("`"))) {
      open = { char: fence.charAt(0), length: fence.length };
      out.push(" ");
      continue;
    }
    out.push(line);
  }
  return out.join("\n");
}

// A GFM table delimiter row such as `| --- | :-: |`. Each repeated part starts with a
// pipe, so the pattern has no overlapping repetitions and runs in linear time.
const TABLE_DELIMITER = /^\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?$/;

function isTableDelimiter(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.includes("|") && TABLE_DELIMITER.test(trimmed);
}

/**
 * Turns an assistant message (markdown) into plain text for the speech model.
 * Code blocks are skipped, links keep their label, and markup symbols are dropped.
 */
export function markdownToSpeechText(markdown: string): string {
  let text = markdown.replace(/\r\n?/g, "\n");

  // Most prose replies have no fences, links or tables. Do not split or walk
  // every line for an absent construct, especially for long read-aloud replies.
  if (text.includes("```") || text.includes("~~~")) {
    text = stripFencedBlocks(text);
  }
  if (text.includes("](")) {
    text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, " ");
    text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  }
  // Match code spans before tags so a compact comparison isn't mistaken for markup.
  // Quoted attribute values can themselves contain angle brackets.
  if (/[`<]/.test(text)) {
    text = text.replace(
      /`([^`]*)`|<[!?][^<>]*>|<\/?[A-Za-z](?:[^<>"']|"[^"]*"|'[^']*')*>/g,
      (_, code: string | undefined) => code ?? " ",
    );
  }

  text = text.replace(/^\s{0,3}(#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/gm, "");
  if (text.includes("|")) {
    text = text
      .split("\n")
      .map((line) => (isTableDelimiter(line) ? " " : line))
      .join("\n")
      .replace(/\|/g, " ");
  }
  text = text.replace(/\*+|~~|__/g, "");

  return text.replace(/\s+/g, " ").trim();
}
