/** 1-based grid coordinates: row 1 is the first row, column 1 is column A. */
export interface GridPosition {
  readonly row: number;
  readonly column: number;
}

export interface GridSelection {
  readonly anchor: GridPosition;
  readonly active: GridPosition;
}

export function columnLabel(column: number): string {
  return String.fromCharCode("A".charCodeAt(0) + column - 1);
}

export function cellKey(position: GridPosition): string {
  return `${columnLabel(position.column)}${position.row}`;
}

export function clampPosition(
  position: GridPosition,
  rowCount: number,
  columnCount: number,
): GridPosition {
  return {
    row: Math.min(Math.max(position.row, 1), rowCount),
    column: Math.min(Math.max(position.column, 1), columnCount),
  };
}

export function selectionBounds(selection: GridSelection) {
  return {
    rowStart: Math.min(selection.anchor.row, selection.active.row),
    rowEnd: Math.max(selection.anchor.row, selection.active.row),
    columnStart: Math.min(selection.anchor.column, selection.active.column),
    columnEnd: Math.max(selection.anchor.column, selection.active.column),
  };
}

export function selectionKeys(selection: GridSelection): string[] {
  const { rowStart, rowEnd, columnStart, columnEnd } = selectionBounds(selection);
  const keys: string[] = [];
  for (let row = rowStart; row <= rowEnd; row += 1) {
    for (let column = columnStart; column <= columnEnd; column += 1) {
      keys.push(cellKey({ row, column }));
    }
  }
  return keys;
}

const NUMERIC_TEXT = /^-?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i;

export function isNumericText(text: string): boolean {
  return NUMERIC_TEXT.test(text.trim());
}

export interface SelectionSummary {
  readonly sum: number;
  readonly average: number | null;
  readonly numericCount: number;
}

/** Client-side summary for the status bar. It reads the server's display values, so it matches the grid. */
export function summarizeSelection(
  keys: ReadonlyArray<string>,
  values: Readonly<Record<string, string>>,
): SelectionSummary {
  let sum = 0;
  let numericCount = 0;
  for (const key of keys) {
    const text = values[key];
    if (text === undefined || !isNumericText(text)) continue;
    sum += Number(text);
    numericCount += 1;
  }
  return {
    sum,
    average: numericCount === 0 ? null : sum / numericCount,
    numericCount,
  };
}

export function formatSummaryNumber(value: number): string {
  return String(Number(value.toPrecision(12)));
}
