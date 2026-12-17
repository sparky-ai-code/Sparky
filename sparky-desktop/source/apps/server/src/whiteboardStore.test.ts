// @effect-diagnostics nodeBuiltinImport:off preferSchemaOverJson:off
import * as NodeFSP from "node:fs/promises";
import * as NodeOs from "node:os";
import * as NodePath from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { expect, it, vi } from "vite-plus/test";
import * as ServerConfig from "./config.ts";
import * as WhiteboardStore from "./whiteboardStore.ts";

vi.mock("node:fs/promises", async (importOriginal) => {
  const original = await importOriginal<typeof import("node:fs/promises")>();
  return { ...original, readFile: vi.fn(original.readFile) };
});

it("reads at most four boards at once without reordering ties or skipping valid neighbors", async () => {
  const root = await NodeFSP.mkdtemp(NodePath.join(NodeOs.tmpdir(), "sparky-whiteboard-list-"));
  const readFile = vi.mocked(NodeFSP.readFile);
  const fs = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
  try {
    const config = ServerConfig.layerTest(process.cwd(), root).pipe(
      Layer.provide(NodeServices.layer),
    );
    const { whiteboardsDir } = await Effect.runPromise(
      ServerConfig.ServerConfig.pipe(Effect.provide(config)),
    );
    const store = await Effect.runPromise(
      WhiteboardStore.WhiteboardStoreService.pipe(
        Effect.provide(WhiteboardStore.layer.pipe(Layer.provide(config))),
      ),
    );
    expect(await Effect.runPromise(store.list())).toEqual({ whiteboards: [] });

    await NodeFSP.mkdir(whiteboardsDir, { recursive: true });
    const ids = Array.from({ length: 11 }, (_, index) => "board-" + String(index).padStart(2, "0"));
    await Promise.all(
      ids.map((id, index) => {
        const updatedAt = index === 10 ? "2026-01-02T00:00:00Z" : "2026-01-01T00:00:00Z";
        return NodeFSP.writeFile(
          NodePath.join(whiteboardsDir, id + ".json"),
          index === 3
            ? "{"
            : JSON.stringify({
                version: 1,
                whiteboard: {
                  id,
                  title: "Title " + id,
                  elements: [],
                  camera: { x: 0, y: 0, zoom: 1 },
                  createdAt: "2026-01-01T00:00:00Z",
                  updatedAt,
                },
              }),
        );
      }),
    );
    await NodeFSP.writeFile(NodePath.join(whiteboardsDir, "not_a_valid_id.json"), "{");

    let inFlight = 0;
    let peak = 0;
    const starts: string[] = [];
    readFile.mockImplementation(async (...args) => {
      const path = args[0];
      if (typeof path !== "string" || NodePath.dirname(path) !== whiteboardsDir) {
        return fs.readFile(...args);
      }
      starts.push(NodePath.basename(path));
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      try {
        return await fs.readFile(...args);
      } finally {
        inFlight -= 1;
      }
    });

    const result = await Effect.runPromise(store.list());
    const directoryOrder = (await NodeFSP.readdir(whiteboardsDir)).filter((name) =>
      name.startsWith("board-"),
    );
    const expected = [
      "board-10.json",
      ...directoryOrder.filter((name) => name !== "board-10.json" && name !== "board-03.json"),
    ];
    expect(result.whiteboards.map((board) => board.id + ".json")).toEqual(expected);
    expect(result.whiteboards.every((board) => board.elementCount === 0)).toBe(true);
    expect(starts).toEqual(directoryOrder);
    expect(peak).toBe(4);
    expect(inFlight).toBe(0);
  } finally {
    readFile.mockImplementation(fs.readFile);
    await NodeFSP.rm(root, { recursive: true, force: true });
  }
});
