export interface TerminalHistory {
  history: string;
  historyLineBreaks: number;
}

export function countTerminalLineBreaks(text: string): number {
  let count = 0;
  for (let offset = text.indexOf("\n"); offset !== -1; offset = text.indexOf("\n", offset + 1)) {
    count += 1;
  }
  return count;
}

function offsetAfterLineBreaks(text: string, lineBreaks: number): number {
  let offset = 0;
  for (let count = 0; count < lineBreaks; count += 1) {
    offset = text.indexOf("\n", offset) + 1;
  }
  return offset;
}

/** Update the persisted scrollback without re-splitting every existing line. */
export function appendTerminalHistory(
  state: TerminalHistory,
  chunk: string,
  maxLines: number,
): void {
  if (chunk.length === 0) return;
  const hasTrailingNewline = chunk.endsWith("\n");
  const retainedLines = Math.ceil(maxLines);
  if (retainedLines <= 0) {
    state.history = hasTrailingNewline ? "\n" : "";
    state.historyLineBreaks = Number(hasTrailingNewline);
    return;
  }

  const nextLineBreaks = state.historyLineBreaks + countTerminalLineBreaks(chunk);
  const overflow = nextLineBreaks + (hasTrailingNewline ? 0 : 1) - retainedLines;

  if (!(overflow > 0)) {
    state.history += chunk;
    state.historyLineBreaks = nextLineBreaks;
    return;
  }

  // Trim before concatenation, so we only look in one segment and don't
  // flatten a large combined string. In steady state overflow is usually one.
  state.history =
    overflow <= state.historyLineBreaks
      ? state.history.slice(offsetAfterLineBreaks(state.history, overflow)) + chunk
      : chunk.slice(offsetAfterLineBreaks(chunk, overflow - state.historyLineBreaks));
  state.historyLineBreaks = nextLineBreaks - overflow;
}
