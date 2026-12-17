import { describe, expect, it } from "vite-plus/test";

import { appendTerminalHistory, countTerminalLineBreaks } from "./terminalHistory.ts";

function previousCap(text: string, maxLines: number): string {
  if (text === "") return text;
  const trailing = text.endsWith("\n");
  const lines = text.split("\n");
  if (trailing) lines.pop();
  if (lines.length <= maxLines) return text;
  return lines.slice(lines.length - maxLines).join("\n") + (trailing ? "\n" : "");
}

describe("terminal scrollback", () => {
  it("keeps multiline persisted scrollback parity across chunk boundaries and clear/reload", () => {
    const samples = [
      "prefix 🌍",
      "λ\n",
      "\n",
      "z\r\n",
      "worker\rupdate",
      "\nchunk\nnext",
      "",
      "final",
    ];
    for (const limit of [0, 1, 1.5, 5, 5000, Number.POSITIVE_INFINITY, Number.NaN]) {
      let expected = previousCap("from file\nheader", limit);
      const state = {
        history: expected,
        historyLineBreaks: countTerminalLineBreaks(expected),
      };
      for (let index = 0; index < 160; index += 1) {
        if (index === 80) {
          expected = "";
          Object.assign(state, { history: "", historyLineBreaks: 0 });
        }
        const chunk = samples[(index * 17) % samples.length]!;
        if (chunk.length > 0) expected = previousCap(expected + chunk, limit);
        appendTerminalHistory(state, chunk, limit);
        expect(state.history).toBe(expected);
        expect(state.historyLineBreaks).toBe(countTerminalLineBreaks(expected));
      }
    }
  });

  it("drops an entire previous scrollback when the newest chunk exceeds the limit", () => {
    const state = { history: "old\nline", historyLineBreaks: 1 };
    appendTerminalHistory(state, "n\n".repeat(5500) + "last", 5000);
    expect(state.history).toBe("n\n".repeat(4999) + "last");
    expect(state.historyLineBreaks).toBe(4999);
  });
});
