import * as Schema from "effect/Schema";

/** Local spreadsheet artifacts live in Sparky's userdata folder; nothing is synced. */
export const SpreadsheetArtifactKind = Schema.Literal("spreadsheet");
export type SpreadsheetArtifactKind = typeof SpreadsheetArtifactKind.Type;

export const SPREADSHEET_MAX_ROWS = 1000;
export const SPREADSHEET_MAX_COLUMNS = 26;
export const SPREADSHEET_MAX_CELL_LENGTH = 2000;
export const SPREADSHEET_MAX_TITLE_LENGTH = 200;
export const SPREADSHEET_DEFAULT_ROWS = 50;
export const SPREADSHEET_DEFAULT_COLUMNS = 8;

const GridDimension = (max: number) =>
  Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: max }));

/**
 * Sparse cell map keyed by A1-style reference (for example "B3").
 * Values are raw user input: plain text, a number, or a formula starting with "=".
 */
export const SpreadsheetCells = Schema.Record(Schema.String, Schema.String);
export type SpreadsheetCells = typeof SpreadsheetCells.Type;

export const Spreadsheet = Schema.Struct({
  kind: SpreadsheetArtifactKind,
  id: Schema.String,
  title: Schema.String,
  rowCount: GridDimension(SPREADSHEET_MAX_ROWS),
  columnCount: GridDimension(SPREADSHEET_MAX_COLUMNS),
  cells: SpreadsheetCells,
  createdAt: Schema.String,
  updatedAt: Schema.String,
});
export type Spreadsheet = typeof Spreadsheet.Type;

export const SpreadsheetSummary = Schema.Struct({
  kind: SpreadsheetArtifactKind,
  id: Schema.String,
  title: Schema.String,
  rowCount: GridDimension(SPREADSHEET_MAX_ROWS),
  columnCount: GridDimension(SPREADSHEET_MAX_COLUMNS),
  updatedAt: Schema.String,
});
export type SpreadsheetSummary = typeof SpreadsheetSummary.Type;

/** A stored spreadsheet plus the display text the server computed for each non-empty cell. */
export const SpreadsheetSnapshot = Schema.Struct({
  ...Spreadsheet.fields,
  values: Schema.Record(Schema.String, Schema.String),
});
export type SpreadsheetSnapshot = typeof SpreadsheetSnapshot.Type;

export const SpreadsheetListResult = Schema.Struct({
  spreadsheets: Schema.Array(SpreadsheetSummary),
});
export type SpreadsheetListResult = typeof SpreadsheetListResult.Type;

export const SpreadsheetCreateInput = Schema.Struct({
  title: Schema.optional(Schema.String),
  rowCount: Schema.optional(GridDimension(SPREADSHEET_MAX_ROWS)),
  columnCount: Schema.optional(GridDimension(SPREADSHEET_MAX_COLUMNS)),
});
export type SpreadsheetCreateInput = typeof SpreadsheetCreateInput.Type;

export const SpreadsheetReadInput = Schema.Struct({
  id: Schema.String,
});
export type SpreadsheetReadInput = typeof SpreadsheetReadInput.Type;

/**
 * Partial update. When `cells` is present it replaces the whole cell map,
 * which keeps CSV import and grid edits to one atomic write.
 */
export const SpreadsheetUpdateInput = Schema.Struct({
  id: Schema.String,
  title: Schema.optional(Schema.String),
  rowCount: Schema.optional(GridDimension(SPREADSHEET_MAX_ROWS)),
  columnCount: Schema.optional(GridDimension(SPREADSHEET_MAX_COLUMNS)),
  cells: Schema.optional(SpreadsheetCells),
});
export type SpreadsheetUpdateInput = typeof SpreadsheetUpdateInput.Type;

export class SpreadsheetError extends Schema.TaggedErrorClass<SpreadsheetError>()(
  "SpreadsheetError",
  {
    operation: Schema.String,
    message: Schema.String,
  },
) {}
