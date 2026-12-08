import { SPREADSHEET_MAX_COLUMNS, SPREADSHEET_MAX_ROWS } from "@sparky/contracts";

/** 1-based position: row 1 is the first row, column 1 is column A. */
export interface CellPosition {
  readonly row: number;
  readonly column: number;
}

const CELL_REFERENCE = /^([A-Z])([1-9][0-9]{0,3})$/;

/**
 * Parses an A1-style reference such as "A1" or "c12". Returns null when the
 * text is not a reference or points outside the spreadsheet grid limits.
 */
export function parseCellReference(reference: string): CellPosition | null {
  const match = CELL_REFERENCE.exec(reference.trim().toUpperCase());
  if (match === null) return null;
  const column = match[1]!.charCodeAt(0) - "A".charCodeAt(0) + 1;
  const row = Number(match[2]);
  if (column > SPREADSHEET_MAX_COLUMNS || row > SPREADSHEET_MAX_ROWS) return null;
  return { row, column };
}

export function formatCellReference(position: CellPosition): string {
  return `${String.fromCharCode("A".charCodeAt(0) + position.column - 1)}${position.row}`;
}
