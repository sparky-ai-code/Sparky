import type { Spreadsheet, SpreadsheetCells, SpreadsheetSnapshot } from "@sparky/contracts";

import { type CellPosition, formatCellReference, parseCellReference } from "./cellReference.ts";

/**
 * Formula evaluation for spreadsheet cells. Supported forms:
 *   =SUM(args) =AVERAGE(args) =COUNT(args)
 *   args are numbers, cell references (A1), ranges (A1:B3), or nested calls.
 *   =A1 and =42 return that single value.
 * Errors follow spreadsheet convention and propagate through calls.
 */

export type SpreadsheetErrorCode =
  | "#ERROR!"
  | "#REF!"
  | "#NAME?"
  | "#VALUE!"
  | "#DIV/0!"
  | "#NUM!"
  | "#CYCLE!";

type CellResult =
  | { readonly kind: "empty" }
  | { readonly kind: "number"; readonly value: number }
  | { readonly kind: "text"; readonly value: string }
  | { readonly kind: "error"; readonly code: SpreadsheetErrorCode };

type Token =
  | { readonly kind: "word"; readonly text: string }
  | { readonly kind: "number"; readonly value: number }
  | { readonly kind: "punct"; readonly text: "(" | ")" | "," | ":" };

type Node =
  | { readonly type: "number"; readonly value: number }
  | { readonly type: "ref"; readonly position: CellPosition }
  | { readonly type: "badRef" }
  | { readonly type: "range"; readonly from: CellPosition; readonly to: CellPosition }
  | { readonly type: "name" }
  | { readonly type: "call"; readonly name: string; readonly args: ReadonlyArray<Node> };

const EMPTY: CellResult = { kind: "empty" };
const NUMBER_LITERAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const TOKEN = /\s*(?:([A-Za-z][A-Za-z0-9]*)|(\d+(?:\.\d*)?|\.\d+)|([(),:]))/y;
const REFERENCE_SHAPE = /^[A-Za-z][0-9]*$/;
const FUNCTIONS = new Set(["SUM", "AVERAGE", "COUNT"]);

function tokenize(source: string): ReadonlyArray<Token> | null {
  const tokens: Token[] = [];
  let index = 0;
  while (index < source.length) {
    TOKEN.lastIndex = index;
    const match = TOKEN.exec(source);
    if (match === null) {
      return source.slice(index).trim() === "" ? tokens : null;
    }
    index = TOKEN.lastIndex;
    if (match[1] !== undefined) {
      tokens.push({ kind: "word", text: match[1] });
    } else if (match[2] !== undefined) {
      tokens.push({ kind: "number", value: Number(match[2]) });
    } else if (match[3] !== undefined) {
      tokens.push({ kind: "punct", text: match[3] as "(" | ")" | "," | ":" });
    }
  }
  return tokens;
}

class ParseFailure {}

/** Recursive-descent parser over the token list. Throws ParseFailure on bad syntax. */
function parse(tokens: ReadonlyArray<Token>): Node {
  let index = 0;
  const peek = (offset = 0) => tokens[index + offset];
  const isPunct = (text: string, offset = 0) => {
    const token = peek(offset);
    return token?.kind === "punct" && token.text === text;
  };

  const parseReferenceWord = (text: string): Node => {
    if (!REFERENCE_SHAPE.test(text) || !/[0-9]/.test(text)) return { type: "name" };
    const position = parseCellReference(text);
    return position === null ? { type: "badRef" } : { type: "ref", position };
  };

  const parseExpression = (): Node => {
    const token = peek();
    if (token === undefined) throw new ParseFailure();
    if (token.kind === "number") {
      index += 1;
      return { type: "number", value: token.value };
    }
    if (token.kind !== "word") throw new ParseFailure();

    if (isPunct("(", 1)) {
      index += 2;
      const args: Node[] = [];
      if (isPunct(")")) {
        index += 1;
        return { type: "call", name: token.text.toUpperCase(), args };
      }
      for (;;) {
        args.push(parseExpression());
        if (isPunct(",")) {
          index += 1;
          continue;
        }
        if (isPunct(")")) {
          index += 1;
          return { type: "call", name: token.text.toUpperCase(), args };
        }
        throw new ParseFailure();
      }
    }

    index += 1;
    const start = parseReferenceWord(token.text);
    if (start.type !== "ref" || !isPunct(":")) return start;
    index += 1;
    const endToken = peek();
    if (endToken?.kind !== "word") throw new ParseFailure();
    index += 1;
    const end = parseReferenceWord(endToken.text);
    if (end.type !== "ref") throw new ParseFailure();
    return { type: "range", from: start.position, to: end.position };
  };

  const root = parseExpression();
  if (index !== tokens.length) throw new ParseFailure();
  return root;
}

function errorResult(code: SpreadsheetErrorCode): CellResult {
  return { kind: "error", code };
}

/** Returns the displayed text for a cell result. */
function displayText(result: CellResult): string | null {
  switch (result.kind) {
    case "empty":
      return null;
    case "number":
      return formatNumber(result.value);
    case "text":
      return result.value;
    case "error":
      return result.code;
  }
}

/** Trims float noise such as 0.1 + 0.2 so that totals read the way they were typed. */
export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return "#NUM!";
  return String(Number(value.toPrecision(12)));
}

function createEvaluator(cells: SpreadsheetCells, populatedKeys: ReadonlyArray<string>) {
  const memo = new Map<string, CellResult>();
  const active = new Set<string>();

  let sparseCells: ReadonlyArray<CellPosition & { readonly key: string }> | undefined;
  const getSparseCells = () =>
    (sparseCells ??= populatedKeys
      .flatMap((key) => {
        const position = parseCellReference(key);
        // Range lookups only use canonical uppercase addresses.
        return position && formatCellReference(position) === key ? [{ ...position, key }] : [];
      })
      .sort((left, right) => left.row - right.row || left.column - right.column));

  const evaluateFormula = (source: string): CellResult => {
    const tokens = tokenize(source);
    if (tokens === null || tokens.length === 0) return errorResult("#ERROR!");
    let root: Node;
    try {
      root = parse(tokens);
    } catch (cause) {
      if (cause instanceof ParseFailure) return errorResult("#ERROR!");
      throw cause;
    }
    return evaluateNode(root);
  };

  const cellResult = (key: string): CellResult => {
    const cached = memo.get(key);
    if (cached !== undefined) return cached;
    const raw = cells[key] ?? "";
    if (raw.trim() === "") return EMPTY;
    if (!raw.startsWith("=")) {
      const trimmed = raw.trim();
      return NUMBER_LITERAL.test(trimmed)
        ? { kind: "number", value: Number(trimmed) }
        : { kind: "text", value: raw };
    }
    // A cell that refers back to itself, directly or through others, is a cycle.
    if (active.has(key)) return errorResult("#CYCLE!");
    active.add(key);
    const result = evaluateFormula(raw.slice(1));
    active.delete(key);
    memo.set(key, result);
    return result;
  };

  /**
   * Reduces one argument (or every cell in a range) into the running total.
   * Returns an error result instead when an argument is or contains an error.
   */
  const collectNumbers = (
    args: ReadonlyArray<Node>,
  ): { readonly sum: number; readonly count: number } | CellResult => {
    let sum = 0;
    let count = 0;
    const add = (result: CellResult): CellResult | null => {
      if (result.kind === "error") return result;
      if (result.kind === "number") {
        sum += result.value;
        count += 1;
      }
      return null;
    };
    for (const arg of args) {
      if (arg.type === "number") {
        sum += arg.value;
        count += 1;
        continue;
      }
      if (arg.type === "call") {
        const nested = evaluateNode(arg);
        const failed = add(nested);
        if (failed !== null) return failed;
        continue;
      }
      if (arg.type === "ref") {
        const failed = add(cellResult(formatCellReference(arg.position)));
        if (failed !== null) return failed;
        continue;
      }
      if (arg.type === "range") {
        const rowStart = Math.min(arg.from.row, arg.to.row);
        const rowEnd = Math.max(arg.from.row, arg.to.row);
        const columnStart = Math.min(arg.from.column, arg.to.column);
        const columnEnd = Math.max(arg.from.column, arg.to.column);
        const area = (rowEnd - rowStart + 1) * (columnEnd - columnStart + 1);
        if (area > Math.max(256, populatedKeys.length * 4)) {
          // Skip known-empty addresses on large, sparse ranges. Keep row-major
          // order for the first propagated error and floating-point addition.
          for (const cell of getSparseCells()) {
            if (cell.row > rowEnd) break;
            if (cell.row < rowStart || cell.column < columnStart || cell.column > columnEnd) {
              continue;
            }
            const failed = add(cellResult(cell.key));
            if (failed !== null) return failed;
          }
        } else {
          for (let row = rowStart; row <= rowEnd; row += 1) {
            for (let column = columnStart; column <= columnEnd; column += 1) {
              const failed = add(cellResult(formatCellReference({ row, column })));
              if (failed !== null) return failed;
            }
          }
        }
        continue;
      }
      if (arg.type === "badRef") return errorResult("#REF!");
      if (arg.type === "name") return errorResult("#NAME?");
      return errorResult("#VALUE!");
    }
    return { sum, count };
  };

  const evaluateNode = (node: Node): CellResult => {
    switch (node.type) {
      case "number":
        return { kind: "number", value: node.value };
      case "ref":
        return cellResult(formatCellReference(node.position));
      case "badRef":
        return errorResult("#REF!");
      case "name":
        return errorResult("#NAME?");
      case "range":
        // A bare range only means something inside a function.
        return errorResult("#VALUE!");
      case "call": {
        if (!FUNCTIONS.has(node.name)) return errorResult("#NAME?");
        const totals = collectNumbers(node.args);
        if ("kind" in totals) return totals;
        if (node.name === "COUNT") return { kind: "number", value: totals.count };
        if (node.name === "SUM") {
          return Number.isFinite(totals.sum)
            ? { kind: "number", value: totals.sum }
            : errorResult("#NUM!");
        }
        if (totals.count === 0) return errorResult("#DIV/0!");
        const average = totals.sum / totals.count;
        return Number.isFinite(average) ? { kind: "number", value: average } : errorResult("#NUM!");
      }
    }
  };

  return { cellResult };
}

/**
 * Computes the displayed value of every non-empty cell. The result is keyed
 * the same way as the input, so the grid can render values and edit raw input
 * from the same map.
 */
export function evaluateSpreadsheet(cells: SpreadsheetCells): Record<string, string> {
  const populatedKeys = Object.keys(cells);
  const { cellResult } = createEvaluator(cells, populatedKeys);
  const values: Record<string, string> = {};
  for (const key of populatedKeys) {
    const text = displayText(cellResult(key));
    if (text !== null) values[key] = text;
  }
  return values;
}

/** Adds computed display values to a stored spreadsheet for the RPC response. */
export function toSpreadsheetSnapshot(sheet: Spreadsheet): SpreadsheetSnapshot {
  return { ...sheet, values: evaluateSpreadsheet(sheet.cells) };
}
