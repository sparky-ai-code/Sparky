// @effect-diagnostics globalDateInEffect:off cryptoRandomUUIDInEffect:off preferSchemaOverJson:off schemaSyncInEffect:off
import {
  SPREADSHEET_DEFAULT_COLUMNS,
  SPREADSHEET_DEFAULT_ROWS,
  SPREADSHEET_MAX_CELL_LENGTH,
  SPREADSHEET_MAX_TITLE_LENGTH,
  Spreadsheet,
  SpreadsheetCells,
  SpreadsheetCreateInput,
  SpreadsheetError,
  SpreadsheetListResult,
  SpreadsheetReadInput,
  SpreadsheetSummary,
  SpreadsheetUpdateInput,
} from "@sparky/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import { writeFileStringAtomically } from "../atomicWrite.ts";
import * as ServerConfig from "../config.ts";
import { formatCellReference, parseCellReference } from "./cellReference.ts";

const SPREADSHEET_DIRECTORY_NAME = "spreadsheets";
const DEFAULT_TITLE = "Untitled spreadsheet";
const SPREADSHEET_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export class SpreadsheetStoreService extends Context.Service<
  SpreadsheetStoreService,
  {
    readonly list: () => Effect.Effect<SpreadsheetListResult, SpreadsheetError>;
    readonly create: (input: SpreadsheetCreateInput) => Effect.Effect<Spreadsheet, SpreadsheetError>;
    readonly read: (input: SpreadsheetReadInput) => Effect.Effect<Spreadsheet, SpreadsheetError>;
    readonly update: (input: SpreadsheetUpdateInput) => Effect.Effect<Spreadsheet, SpreadsheetError>;
  }
>()("t3/spreadsheet/spreadsheetStore/SpreadsheetStoreService") {}

const invalid = (operation: string, message: string) => new SpreadsheetError({ operation, message });

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function toSummary(sheet: Spreadsheet): SpreadsheetSummary {
  return {
    kind: sheet.kind,
    id: sheet.id,
    title: sheet.title,
    rowCount: sheet.rowCount,
    columnCount: sheet.columnCount,
    updatedAt: sheet.updatedAt,
  };
}

function validateTitle(operation: string, title: string) {
  const trimmed = title.trim();
  if (trimmed.length > SPREADSHEET_MAX_TITLE_LENGTH) {
    return Effect.fail(
      invalid(operation, `Spreadsheet titles can be at most ${SPREADSHEET_MAX_TITLE_LENGTH} characters.`),
    );
  }
  return Effect.succeed(trimmed.length === 0 ? DEFAULT_TITLE : trimmed);
}

/**
 * Normalises every reference to canonical upper-case A1 form, drops empty
 * cells, and rejects anything outside the grid. Used for every write so the
 * file on disk never holds a cell that the grid cannot show.
 */
function validateCells(
  operation: string,
  cells: SpreadsheetCells,
  rowCount: number,
  columnCount: number,
) {
  const next: Record<string, string> = {};
  // RPC cell maps contain decoded strings; enumerate own keys in their
  // original order without allocating an entry tuple per populated cell.
  for (const reference of Object.keys(cells)) {
    const raw = cells[reference]!;
    const position = parseCellReference(reference);
    if (position === null) {
      return Effect.fail(invalid(operation, `'${reference}' is not a valid cell reference.`));
    }
    if (position.row > rowCount || position.column > columnCount) {
      return Effect.fail(
        invalid(
          operation,
          `Cell ${formatCellReference(position)} is outside the ${rowCount} x ${columnCount} grid.`,
        ),
      );
    }
    if (raw.length > SPREADSHEET_MAX_CELL_LENGTH) {
      return Effect.fail(
        invalid(
          operation,
          `Cell ${formatCellReference(position)} is longer than ${SPREADSHEET_MAX_CELL_LENGTH} characters.`,
        ),
      );
    }
    if (raw.length === 0) continue;
    // A parsed reference already has canonical digits and a single column
    // letter after trimming and case folding, so reuse that spelling.
    next[reference.trim().toUpperCase()] = raw;
  }
  return Effect.succeed(next);
}

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const writeSemaphore = yield* Semaphore.make(1);
  const directory = path.join(config.stateDir, SPREADSHEET_DIRECTORY_NAME);

  const filePathFor = (id: string) => path.join(directory, `${id}.json`);

  const loadSpreadsheet = (operation: string, id: string) =>
    Effect.gen(function* () {
      if (!SPREADSHEET_ID_PATTERN.test(id)) {
        return yield* Effect.fail(invalid(operation, `Spreadsheet id '${id}' is not valid.`));
      }
      const filePath = filePathFor(id);
      const exists = yield* fileSystem.exists(filePath).pipe(
        Effect.mapError((cause) => invalid(operation, errorText(cause))),
      );
      if (!exists) {
        return yield* Effect.fail(invalid(operation, `Spreadsheet '${id}' was not found.`));
      }
      const raw = yield* fileSystem.readFileString(filePath).pipe(
        Effect.mapError((cause) => invalid(operation, errorText(cause))),
      );
      return yield* Effect.try({
        try: () => Schema.decodeUnknownSync(Spreadsheet)(JSON.parse(raw)),
        catch: (cause) =>
          invalid(operation, `Spreadsheet file for '${id}' is unreadable: ${errorText(cause)}`),
      });
    });

  const saveSpreadsheet = (operation: string, sheet: Spreadsheet) =>
    writeFileStringAtomically({
      filePath: filePathFor(sheet.id),
      contents: `${JSON.stringify(sheet, null, 2)}\n`,
    }).pipe(
      Effect.provideService(FileSystem.FileSystem, fileSystem),
      Effect.provideService(Path.Path, path),
      Effect.mapError((cause) => invalid(operation, errorText(cause))),
    );

  const list = () =>
    writeSemaphore.withPermit(
      Effect.gen(function* () {
        const entries = yield* fileSystem
          .readDirectory(directory)
          .pipe(Effect.orElseSucceed(() => [] as ReadonlyArray<string>));
        const spreadsheets: SpreadsheetSummary[] = [];
        for (const entry of entries) {
          if (!entry.endsWith(".json")) continue;
          const id = entry.slice(0, -".json".length);
          if (!SPREADSHEET_ID_PATTERN.test(id)) continue;
          // One corrupt file should not hide every other spreadsheet.
          const sheet = yield* loadSpreadsheet("list", id).pipe(
            Effect.catch((cause) =>
              Effect.logWarning("Skipping unreadable spreadsheet", {
                id,
                detail: cause.message,
              }).pipe(Effect.as(null)),
            ),
          );
          if (sheet !== null) spreadsheets.push(toSummary(sheet));
        }
        spreadsheets.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
        return { spreadsheets };
      }),
    );

  const create = (input: SpreadsheetCreateInput) =>
    writeSemaphore.withPermit(
      Effect.gen(function* () {
        const title = yield* validateTitle("create", input.title ?? "");
        const now = new Date().toISOString();
        const sheet: Spreadsheet = {
          kind: "spreadsheet",
          id: globalThis.crypto.randomUUID(),
          title,
          rowCount: input.rowCount ?? SPREADSHEET_DEFAULT_ROWS,
          columnCount: input.columnCount ?? SPREADSHEET_DEFAULT_COLUMNS,
          cells: {},
          createdAt: now,
          updatedAt: now,
        };
        yield* saveSpreadsheet("create", sheet);
        return sheet;
      }),
    );

  const read = (input: SpreadsheetReadInput) =>
    writeSemaphore.withPermit(loadSpreadsheet("read", input.id));

  const update = (input: SpreadsheetUpdateInput) =>
    writeSemaphore.withPermit(
      Effect.gen(function* () {
        const existing = yield* loadSpreadsheet("update", input.id);
        const title = yield* validateTitle("update", input.title ?? existing.title);
        const rowCount = input.rowCount ?? existing.rowCount;
        const columnCount = input.columnCount ?? existing.columnCount;
        // Re-validate existing cells too, so shrinking the grid cannot strand cells outside it.
        const cells = yield* validateCells(
          "update",
          input.cells ?? existing.cells,
          rowCount,
          columnCount,
        );
        const next: Spreadsheet = {
          ...existing,
          title,
          rowCount,
          columnCount,
          cells,
          updatedAt: new Date().toISOString(),
        };
        yield* saveSpreadsheet("update", next);
        return next;
      }),
    );

  return { list, create, read, update };
});

export const layer = Layer.effect(SpreadsheetStoreService, make);
