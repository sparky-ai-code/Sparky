import { describe, expect, it } from "vite-plus/test";

import { summarizeSelection } from "./spreadsheetModel";

describe("spreadsheet range status", () => {
  it("counts every selected cell but only includes numeric displayed values in the summary", () => {
    const summary = summarizeSelection(
      { anchor: { row: 3, column: 2 }, active: { row: 1, column: 1 } },
      { A1: " 2.5 ", B1: "#VALUE!", B2: "text", A3: "-5e-1", C2: "99", A4: "9" },
    );
    expect(summary).toEqual({ cellCount: 6, sum: 2, average: 1, numericCount: 2 });
  });

  it("preserves row-first floating-point addition when the selection is reversed", () => {
    const summary = summarizeSelection(
      { anchor: { row: 2, column: 2 }, active: { row: 1, column: 1 } },
      { B2: "0", A2: "1", B1: "-1e24", A1: "1e24" },
    );
    expect(summary).toEqual({ cellCount: 4, sum: 1, average: 0.25, numericCount: 4 });
  });

  it("keeps -0 equivalent to the existing sum for a single selected cell", () => {
    const position = { row: 3, column: 6 };
    expect(summarizeSelection({ anchor: position, active: position }, { F3: "-0" })).toEqual({
      cellCount: 1,
      sum: 0,
      average: 0,
      numericCount: 1,
    });
  });

  it("returns a usable selection count when no cells contain numbers", () => {
    expect(
      summarizeSelection(
        { anchor: { row: 1, column: 1 }, active: { row: 1000, column: 26 } },
        { A1: "#REF!", T23: "" },
      ),
    ).toEqual({ cellCount: 26_000, sum: 0, average: null, numericCount: 0 });
  });
});
