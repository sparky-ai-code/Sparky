import { describe, expect, it } from "vite-plus/test";

import { capHistory } from "./terminalHistoryCap.ts";

describe("capHistory", () => {
  it("counts blank lines and preserves the original final newline", () => {
    expect(capHistory("old\none\r\n\nfinal\n", 3)).toBe("one\r\n\nfinal\n");
    expect(capHistory("old\none\r\n\nfinal", 3)).toBe("one\r\n\nfinal");
    expect(capHistory("a\n\n", 1)).toBe("\n");
    expect(capHistory("\na\n", 2)).toBe("\na\n");
  });

  it("finds separators across chunk boundaries without dropping a very wide line", () => {
    const prefix = "stale\n".repeat(100_000);
    const long = "a".repeat(280_000) + "\uD800🚀\uDC00";
    expect(capHistory(prefix + "keep\r\n" + long + "\n", 2)).toBe("keep\r\n" + long + "\n");
    expect(capHistory(prefix + "keep\r\n" + long, 2)).toBe("keep\r\n" + long);
    expect(capHistory(long + long, 2)).toBe(long + long);
  });

  it("preserves code units and handles empty and nonstandard limits", () => {
    expect(capHistory("old\n\uD800x\uDC00", 1)).toBe("\uD800x\uDC00");
    expect(capHistory("old\nnew\n", 0)).toBe("\n");
    expect(capHistory("old\nnew", 0)).toBe("");
    expect(capHistory("", 8)).toBe("");
    expect(capHistory("a\nb\nc", 1.5)).toBe("b\nc");
    expect(capHistory("a\nb\nc", Number.NaN)).toBe("a\nb\nc");
  });
});
