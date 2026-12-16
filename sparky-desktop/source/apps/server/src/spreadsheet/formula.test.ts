import { describe, expect, it } from "vite-plus/test";

import { evaluateSpreadsheet, formatNumber } from "./formula.ts";

describe("evaluateSpreadsheet", () => {
  it("passes plain text and numbers through as display values", () => {
    expect(evaluateSpreadsheet({ A1: "Item", B1: "42", C1: "  " })).toEqual({
      A1: "Item",
      B1: "42",
    });
  });

  it("sums ranges and skips text and empty cells", () => {
    const values = evaluateSpreadsheet({
      A1: "3",
      A2: "4",
      A3: "label",
      A4: "5",
      B1: "=SUM(A1:A4)",
    });
    expect(values.B1).toBe("12");
  });

  it("averages and counts numeric cells only", () => {
    const values = evaluateSpreadsheet({
      A1: "2",
      A2: "4",
      A3: "text",
      B1: "=AVERAGE(A1:A3)",
      B2: "=COUNT(A1:A3)",
    });
    expect(values.B1).toBe("3");
    expect(values.B2).toBe("2");
  });

  it("reports a division error when AVERAGE has no numbers", () => {
    expect(evaluateSpreadsheet({ A1: "x", B1: "=AVERAGE(A1:A2)" }).B1).toBe("#DIV/0!");
  });

  it("accepts a mix of references, numbers, and nested calls", () => {
    const values = evaluateSpreadsheet({
      A1: "1",
      A2: "2",
      B1: "=SUM(A1, A2, 10, COUNT(A1:A2))",
    });
    expect(values.B1).toBe("15");
  });

  it("follows formula references between cells", () => {
    const values = evaluateSpreadsheet({
      A1: "=SUM(A2:A3)",
      A2: "1",
      A3: "=COUNT(A2)",
      B1: "=A1",
    });
    expect(values.A1).toBe("2");
    expect(values.B1).toBe("2");
  });

  it("marks circular references instead of looping", () => {
    const values = evaluateSpreadsheet({
      A1: "=SUM(B1)",
      B1: "=SUM(A1)",
    });
    expect(values.A1).toBe("#CYCLE!");
    expect(values.B1).toBe("#CYCLE!");
  });

  it("propagates errors from inside a range", () => {
    const values = evaluateSpreadsheet({
      A1: "=1/0",
      A2: "5",
      B1: "=SUM(A1:A2)",
    });
    expect(values.A1).toBe("#ERROR!");
    expect(values.B1).toBe("#ERROR!");
  });

  it("reduces a large sparse range in row-major order, regardless of insertion order", () => {
    const values = evaluateSpreadsheet({
      Y1000: "1",
      A500: "1e20",
      B1: "-1e20",
      A1: "3.5",
      A600: " text stays text ",
      B400: "=COUNT(4)",
      A700: "  ",
      a999: "999",
      Z1: "=SUM(Y1000:A1)",
      Z2: "=COUNT(A1:Y1000)",
      Z3: "=AVERAGE(Y900:A900)",
      Z4: "=SUM(A1:Y750)",
    });
    expect(values.Z1).toBe("1");
    expect(values.Z2).toBe("5");
    expect(values.Z3).toBe("#DIV/0!");
    expect(values.Z4).toBe("0");
  });

  it("propagates the earliest error and handles cycles through large sparse ranges", () => {
    const values = evaluateSpreadsheet({
      B900: "=NOTAFUNCTION()",
      A2: "=FIND(",
      Z1: "=SUM(B1000:A1)",
      D1: "=COUNT(C1:D1000)",
    });
    expect(values.Z1).toBe("#ERROR!");
    expect(values.D1).toBe("#CYCLE!");
  });

  it("returns #NAME? for unknown functions and #REF! for out-of-grid references", () => {
    expect(evaluateSpreadsheet({ A1: "=MAX(1,2)" }).A1).toBe("#NAME?");
    expect(evaluateSpreadsheet({ A1: "=SUM(A0)" }).A1).toBe("#REF!");
  });

  it("returns #ERROR! for malformed formulas", () => {
    expect(evaluateSpreadsheet({ A1: "=SUM(1,2" }).A1).toBe("#ERROR!");
    expect(evaluateSpreadsheet({ A1: "=" }).A1).toBe("#ERROR!");
  });
});

describe("formatNumber", () => {
  it("removes floating point noise", () => {
    expect(formatNumber(0.1 + 0.2)).toBe("0.3");
  });

  it("reports non-finite values", () => {
    expect(formatNumber(Number.POSITIVE_INFINITY)).toBe("#NUM!");
  });
});
