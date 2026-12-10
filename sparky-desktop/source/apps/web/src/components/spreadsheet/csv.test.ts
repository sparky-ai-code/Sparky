import { describe, expect, it } from "vite-plus/test";

import { csvRowsToSheet, parseCsv, serializeCsv, sheetToCsvRows } from "./csv";

describe("parseCsv", () => {
  it("parses plain rows with LF and CRLF newlines", () => {
    expect(parseCsv("a,b\n1,2\r\n3,4\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
      ["3", "4"],
    ]);
  });

  it("handles quoted commas, doubled quotes, and newlines inside fields", () => {
    expect(parseCsv('name,note\r\n"Smith, J","said ""hi"""\r\n"two\nlines",x')).toEqual([
      ["name", "note"],
      ["Smith, J", 'said "hi"'],
      ["two\nlines", "x"],
    ]);
  });

  it("strips a byte order mark and keeps empty fields", () => {
    expect(parseCsv("﻿A,,C")).toEqual([["A", "", "C"]]);
  });
});

describe("serializeCsv", () => {
  it("quotes only fields that need it and ends with a newline", () => {
    expect(serializeCsv([["plain", "with,comma", 'say "x"']])).toBe(
      'plain,"with,comma","say ""x"""\r\n',
    );
  });

  it("round-trips through parseCsv", () => {
    const rows = [
      ["Item", "Qty"],
      ["Tea, black", "3"],
      ['Mug "large"', ""],
    ];
    expect(parseCsv(serializeCsv(rows))).toEqual(rows);
  });
});

describe("sheetToCsvRows", () => {
  it("exports displayed values cropped to the used range", () => {
    const rows = sheetToCsvRows(
      { A1: "=SUM(B1:B2)", B1: "2", B2: "3", D9: "far away" },
      { A1: "5", B1: "2", B2: "3", D9: "far away" },
    );
    expect(rows).toHaveLength(9);
    expect(rows[0]).toEqual(["5", "2", "", ""]);
    expect(rows[1]).toEqual(["", "3", "", ""]);
    expect(rows[8]).toEqual(["", "", "", "far away"]);
  });
});

describe("csvRowsToSheet", () => {
  it("builds cells keyed by A1 reference and keeps formulas as typed", () => {
    const result = csvRowsToSheet([
      ["a", "=SUM(A2:A3)"],
      ["", "7"],
    ]);
    expect(result).toEqual({
      ok: true,
      cells: { A1: "a", B1: "=SUM(A2:A3)", B2: "7" },
      rowCount: 50,
      columnCount: 8,
    });
  });

  it("rejects files larger than the grid limits", () => {
    const tooWide = csvRowsToSheet([Array.from({ length: 27 }, () => "x")]);
    expect(tooWide.ok).toBe(false);
  });

  it("rejects an empty file", () => {
    expect(csvRowsToSheet([]).ok).toBe(false);
  });
});
