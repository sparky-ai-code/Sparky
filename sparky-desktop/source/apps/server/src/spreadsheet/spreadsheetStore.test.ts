// @effect-diagnostics nodeBuiltinImport:off
import * as NodeServices from "@effect/platform-node/NodeServices";
import { SPREADSHEET_MAX_CELL_LENGTH } from "@sparky/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import { expect, it } from "vite-plus/test";

import * as ServerConfig from "../config.ts";
import { layer, SpreadsheetStoreService } from "./spreadsheetStore.ts";

const withStore = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const baseDir = yield* fileSystem.makeTempDirectoryScoped({ prefix: "sparky-sheet-cells-" });
  return yield* SpreadsheetStoreService.pipe(
    Effect.provide(
      layer.pipe(
        Layer.provide(ServerConfig.ServerConfig.layerTest(process.cwd(), baseDir)),
        Layer.provide(NodeServices.layer),
      ),
    ),
  );
});

it("preserves normalized cell key order, aliases, and values on disk", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const store = yield* withStore;
        const initial = yield* store.create({ rowCount: 1000, columnCount: 26 });
        const cells = {
          " z1000 ": "tail",
          a2: "first",
          "B3 ": "",
          " a2 ": "last",
          c3: "=A2",
          "\u00a0ſ42\ufeff": "same Unicode folding as the parser",
        };
        const updated = yield* store.update({ id: initial.id, cells });
        expect(Object.entries(updated.cells)).toEqual([
          ["Z1000", "tail"],
          ["A2", "last"],
          ["C3", "=A2"],
          ["S42", "same Unicode folding as the parser"],
        ]);
        expect((yield* store.read({ id: initial.id })).cells).toEqual(updated.cells);
        expect(Object.keys(cells)).toEqual([
          " z1000 ",
          "a2",
          "B3 ",
          " a2 ",
          "c3",
          "\u00a0ſ42\ufeff",
        ]);
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  ));

it("reports the first invalid cell in enumeration order and leaves the sheet unchanged", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const store = yield* withStore;
        const initial = yield* store.create({ rowCount: 10, columnCount: 3 });
        const tooLong = "x".repeat(SPREADSHEET_MAX_CELL_LENGTH + 1);
        const cases = [
          [{ A1: "saved?", B2: tooLong, D9: "" }, "Cell B2 is longer"],
          [{ A1: "saved?", D9: "", B2: tooLong }, "Cell D9 is outside the 10 x 3 grid."],
          [{ A1: "saved?", AD12: "", B2: tooLong }, "'AD12' is not a valid cell reference."],
        ] as const;
        for (const [cells, message] of cases) {
          const error = yield* store.update({ id: initial.id, cells }).pipe(Effect.flip);
          expect(error.message).toContain(message);
        }
        expect(yield* store.read({ id: initial.id })).toEqual(initial);
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  ));
