import { describe, expect, it } from "vite-plus/test";

import { capOversizedHistory } from "./terminalHistoryCap.ts";

describe("capOversizedHistory", () => {
  const prefix = "stale\n".repeat(100_000);

  it("counts blank lines and preserves the original final newline", () => {
    expect(capOversizedHistory(prefix + "one\r\n\nfinal\n", 3)).toBe("one\r\n\nfinal\n");
    expect(capOversizedHistory(prefix + "one\r\n\nfinal", 3)).toBe("one\r\n\nfinal");
    expect(capOversizedHistory(prefix + "\n", 1)).toBe("\n");
  });

  it("finds separators across chunk boundaries without changing code units", () => {
    const long = "a".repeat(280_000) + "\uD800🚀\uDC00";
    expect(capOversizedHistory(prefix + "keep\r\n" + long + "\n", 2)).toBe(
      "keep\r\n" + long + "\n",
    );
    expect(capOversizedHistory(prefix + "keep\r\n" + long, 2)).toBe("keep\r\n" + long);
    expect(capOversizedHistory(long + long, 2)).toBe(long + long);
  });

  it("defers small and nonstandard cases to the original cap", () => {
    expect(capOversizedHistory("", 8)).toBeUndefined();
    expect(capOversizedHistory("old\nnew", 1)).toBeUndefined();
    expect(capOversizedHistory(prefix, 1.5)).toBeUndefined();
    expect(capOversizedHistory(prefix, Number.NaN)).toBeUndefined();
    expect(capOversizedHistory(prefix + "end\n", 0)).toBe("\n");
    expect(capOversizedHistory(prefix + "end", 0)).toBe("");
  });
});
