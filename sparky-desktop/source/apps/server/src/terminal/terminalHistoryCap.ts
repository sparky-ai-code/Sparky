const HISTORY_SCAN_CHUNK = 128 * 1024;

/** Keep the newest logical lines without splitting an oversized transcript. */
export function capHistory(history: string, maxLines: number): string {
  if (history.length === 0) return history;
  const hasTrailingNewline = history.endsWith("\n");
  if (history.length <= 4 * HISTORY_SCAN_CHUNK || !Number.isSafeInteger(maxLines)) {
    // The native split is already cheap for ordinary histories. This also
    // preserves the original slice semantics for unusual caller limits.
    const lines = history.split("\n");
    if (hasTrailingNewline) lines.pop();
    if (lines.length <= maxLines) return history;
    const capped = lines.slice(lines.length - maxLines).join("\n");
    return hasTrailingNewline ? capped + "\n" : capped;
  }
  if (maxLines <= 0) return hasTrailingNewline ? "\n" : "";

  let remaining = maxLines;
  let end = history.length - (hasTrailingNewline ? 1 : 0);
  while (end > 0) {
    const start = Math.max(0, end - HISTORY_SCAN_CHUNK);
    const lines = history.slice(start, end).split("\n");
    const separators = lines.length - 1;
    if (separators >= remaining) {
      let tailStart = end;
      for (let i = separators; i > separators - remaining; i -= 1) {
        tailStart -= lines[i]!.length + 1;
      }

      // Materialize only the retained tail; a slice can keep the discarded
      // prefix alive. UTF-16LE preserves all JavaScript code units.
      return Buffer.from(history.slice(tailStart + 1), "utf16le").toString("utf16le");
    }
    remaining -= separators;
    end = start;
  }
  return history;
}
