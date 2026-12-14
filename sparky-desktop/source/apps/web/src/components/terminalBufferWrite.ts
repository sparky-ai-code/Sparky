import type { Terminal } from "@xterm/xterm";

export function writeTerminalBuffer(
  terminal: Pick<Terminal, "write">,
  previous: string,
  current: string,
): void {
  // V8 compares long prefixes faster with slice + equality than startsWith.
  // Only an exact prefix can be appended; a rolling buffer may repeat text.
  if (current.length >= previous.length && current.slice(0, previous.length) === previous) {
    terminal.write(current.slice(previous.length));
    return;
  }

  terminal.write("\u001bc");
  if (current.length > 0) {
    terminal.write(current);
  }
}
