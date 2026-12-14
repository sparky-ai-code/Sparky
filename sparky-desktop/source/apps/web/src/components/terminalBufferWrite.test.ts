import { describe, expect, it } from "vite-plus/test";

import { writeTerminalBuffer } from "./terminalBufferWrite";

function writes(previous: string, current: string): string[] {
  const chunks: string[] = [];
  writeTerminalBuffer({ write: (data) => chunks.push(String(data)) }, previous, current);
  return chunks;
}

describe("writeTerminalBuffer", () => {
  it("writes just the new output, including batched chunks and split control sequences", () => {
    const previous = "line\t🙂\r\n".repeat(25_000) + "\u001b[";
    const output = "32mready\u001b[0m\r\nnext";
    expect(writes(previous, previous + output)).toEqual([output]);
    expect(writes("", previous)).toEqual([previous]);
    expect(writes(previous, previous)).toEqual([""]);
  });

  it("compares exact UTF-16 code units even across a split surrogate", () => {
    expect(writes("a\ud83d", "a🙂b")).toEqual(["\ude42b"]);
    expect(writes("aé", "ae\u0301")).toEqual(["\u001bc", "ae\u0301"]);
  });

  it("replays on a late mismatch, truncation or rolling overlap, and resets on clear", () => {
    const prefix = "entry\r\n".repeat(30_000);
    const before = prefix + "first";
    const after = prefix + "second";
    expect(writes(before, after)).toEqual(["\u001bc", after]);
    expect(writes(before, prefix)).toEqual(["\u001bc", prefix]);
    expect(writes("ababab", "bababa")).toEqual(["\u001bc", "bababa"]);
    expect(writes(before, "")).toEqual(["\u001bc"]);
  });
});
