import {
  SPREADSHEET_DEFAULT_COLUMNS,
  SPREADSHEET_DEFAULT_ROWS,
  SPREADSHEET_MAX_COLUMNS,
  SPREADSHEET_MAX_ROWS,
  type SpreadsheetCells,
} from "@sparky/contracts";

import { cellKey } from "./spreadsheetModel";

/** RFC 4180-style parser: quoted fields, doubled quotes, CR/LF/CRLF newlines, optional BOM. */
export function parseCsv(text: string): string[][] {
  const source = text.replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]!;
    if (inQuotes) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"' && field.length === 0) {
      inQuotes = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\r" || char === "\n") {
      if (char === "\r" && source[index + 1] === "\n") index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function escapeCsvField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

export function serializeCsv(rows: ReadonlyArray<ReadonlyArray<string>>): string {
  return rows.map((row) => row.map(escapeCsvField).join(",")).join("\r\n") + "\r\n";
}

/** Exports what the grid shows: computed values, cropped to the used range. */
export function sheetToCsvRows(
  cells: Readonly<Record<string, string>>,
  values: Readonly<Record<string, string>>,
): string[][] {
  let lastRow = 0;
  let lastColumn = 0;
  for (const key of Object.keys(cells)) {
    const match = /^([A-Z])(\d+)$/.exec(key);
    if (match === null) continue;
    lastColumn = Math.max(lastColumn, match[1]!.charCodeAt(0) - "A".charCodeAt(0) + 1);
    lastRow = Math.max(lastRow, Number(match[2]));
  }
  const rows: string[][] = [];
  for (let row = 1; row <= lastRow; row += 1) {
    const line: string[] = [];
    for (let column = 1; column <= lastColumn; column += 1) {
      line.push(values[cellKey({ row, column })] ?? "");
    }
    rows.push(line);
  }
  return rows;
}

export type CsvImportResult =
  | {
      readonly ok: true;
      readonly cells: SpreadsheetCells;
      readonly rowCount: number;
      readonly columnCount: number;
    }
  | { readonly ok: false; readonly message: string };

/** Turns parsed CSV rows into a cell map. Oversized files are rejected rather than silently cut. */
export function csvRowsToSheet(rows: ReadonlyArray<ReadonlyArray<string>>): CsvImportResult {
  const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
  if (rows.length === 0 || width === 0) {
    return { ok: false, message: "The CSV file has no data." };
  }
  if (rows.length > SPREADSHEET_MAX_ROWS || width > SPREADSHEET_MAX_COLUMNS) {
    return {
      ok: false,
      message: `This CSV has ${rows.length} rows and ${width} columns. Spreadsheets hold up to ${SPREADSHEET_MAX_ROWS} rows and ${SPREADSHEET_MAX_COLUMNS} columns.`,
    };
  }
  const cells: Record<string, string> = {};
  rows.forEach((row, rowIndex) => {
    row.forEach((value, columnIndex) => {
      if (value.length === 0) return;
      cells[cellKey({ row: rowIndex + 1, column: columnIndex + 1 })] = value;
    });
  });
  return {
    ok: true,
    cells,
    rowCount: Math.min(SPREADSHEET_MAX_ROWS, Math.max(rows.length, SPREADSHEET_DEFAULT_ROWS)),
    columnCount: Math.min(
      SPREADSHEET_MAX_COLUMNS,
      Math.max(width, SPREADSHEET_DEFAULT_COLUMNS),
    ),
  };
}
