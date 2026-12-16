import { SPREADSHEET_MAX_COLUMNS, SPREADSHEET_MAX_ROWS } from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";

import { formatCellReference, parseCellReference } from "./cellReference.ts";

const legacyParse = (reference: string) => {
  const match = /^([A-Z])([1-9][0-9]{0,3})$/.exec(reference.trim().toUpperCase());
  if (match === null) return null;
  const column = match[1]!.charCodeAt(0) - 64;
  const row = Number(match[2]);
  if (column > SPREADSHEET_MAX_COLUMNS || row > SPREADSHEET_MAX_ROWS) return null;
  return { row, column };
};

describe("parseCellReference", () => {
  it("matches the legacy parser on every canonical grid cell and round trips", () => {
    const references = [];
    for (let column = 1; column <= SPREADSHEET_MAX_COLUMNS; column++) {
      for (let row = 1; row <= SPREADSHEET_MAX_ROWS; row++) {
        references.push(formatCellReference({ row, column }));
      }
    }
    expect(references.map(parseCellReference)).toEqual(references.map(legacyParse));
    expect(
      references.map((reference) => formatCellReference(parseCellReference(reference)!)),
    ).toEqual(references);
  });

  it("keeps case, Unicode normalization and invalid-coordinate behavior", () => {
    const references = [
      "",
      "a0",
      "B01",
      "c1",
      "D999",
      "Z1000",
      "Z1001",
      "Z99999",
      "Z1\n",
      " a2\t ",
      "\u00a0b2\ufeff",
      "ſ42",
      "ß42",
      "K1",
      "ａ1",
      "C٢",
      "C²",
      "aa1",
      "A١",
      "A\u200b1",
      "A1.0",
      "W 4",
      "Y-1",
      "A\ud800",
      "😀1",
      "1A",
      "A",
    ];
    for (const reference of references) {
      expect(parseCellReference(reference), reference).toEqual(legacyParse(reference));
    }
  });
});
