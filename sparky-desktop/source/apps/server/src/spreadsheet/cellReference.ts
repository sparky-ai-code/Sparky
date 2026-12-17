import { SPREADSHEET_MAX_COLUMNS, SPREADSHEET_MAX_ROWS } from "@sparky/contracts";

/** 1-based position: row 1 is the first row, column 1 is column A. */
export interface CellPosition {
  readonly row: number;
  readonly column: number;
}

const ASCII_A = 65;
const ASCII_ZERO = 48;

/**
 * Parses an A1-style reference such as "A1" or "c12". Returns null when the
 * text is not a reference or points outside the spreadsheet grid limits.
 */
export function parseCellReference(reference: string): CellPosition | null {
  // Keep the existing Unicode trimming and uppercasing, but avoid creating a
  // RegExp match plus its two capture strings for every cell in a range.
  const text = reference.trim().toUpperCase();
  if (text.length < 2 || text.length > 5) return null;
  const column = text.charCodeAt(0) - ASCII_A + 1;
  if (column < 1 || column > 26) return null;

  let row = text.charCodeAt(1) - ASCII_ZERO;
  if (row < 1 || row > 9) return null;
  for (let index = 2; index < text.length; index++) {
    const digit = text.charCodeAt(index) - ASCII_ZERO;
    if (digit < 0 || digit > 9) return null;
    row = row * 10 + digit;
  }
  if (column > SPREADSHEET_MAX_COLUMNS || row > SPREADSHEET_MAX_ROWS) return null;
  return { row, column };
}

export function formatCellReference(position: CellPosition): string {
  return `${String.fromCharCode("A".charCodeAt(0) + position.column - 1)}${position.row}`;
}
