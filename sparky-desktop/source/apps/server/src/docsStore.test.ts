// @effect-diagnostics nodeBuiltinImport:off globalDateInEffect:off preferSchemaOverJson:off
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";

import * as ServerConfig from "./config.ts";
import * as DocsStore from "./docsStore.ts";

const storeLayer = (baseDir: string) =>
  DocsStore.layer.pipe(
    Layer.provide(ServerConfig.ServerConfig.layerTest(process.cwd(), baseDir)),
    Layer.provide(NodeServices.layer),
  );

it.layer(NodeServices.layer, { excludeTestServices: true })("DocsStore", (it) => {
  it.effect("creates, reads, and updates documents, persisting them across store instances", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const baseDir = yield* fileSystem.makeTempDirectoryScoped({ prefix: "sparky-docs-roundtrip-" });

      const first = yield* DocsStore.DocsStoreService.pipe(Effect.provide(storeLayer(baseDir)));
      const created = yield* first.create({ title: "  Plan  ", markdown: "# Plan\n" });
      expect(created.title).toBe("Plan");
      expect(created.markdown).toBe("# Plan\n");

      // A fresh store instance must read the same document from disk.
      const second = yield* DocsStore.DocsStoreService.pipe(Effect.provide(storeLayer(baseDir)));
      expect((yield* second.read({ id: created.id })).markdown).toBe("# Plan\n");

      const updated = yield* second.update({
        id: created.id,
        title: "Roadmap",
        markdown: "## Roadmap\n\n- Ship docs\n",
      });
      expect(updated).toMatchObject({
        id: created.id,
        title: "Roadmap",
        createdAt: created.createdAt,
      });

      const listed = yield* second.list();
      expect(listed.docs).toEqual([
        {
          id: created.id,
          title: "Roadmap",
          createdAt: created.createdAt,
          updatedAt: updated.updatedAt,
        },
      ]);
    }),
  );

  it.effect("uses a default title and empty body when a document is created without input", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const baseDir = yield* fileSystem.makeTempDirectoryScoped({ prefix: "sparky-docs-defaults-" });
      const store = yield* DocsStore.DocsStoreService.pipe(Effect.provide(storeLayer(baseDir)));

      const created = yield* store.create({});
      expect(created).toMatchObject({ title: "Untitled document", markdown: "" });
      expect((yield* store.list()).docs.map((doc) => doc.id)).toEqual([created.id]);
    }),
  );

  it.effect("rejects document ids that are not generated UUIDs", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const baseDir = yield* fileSystem.makeTempDirectoryScoped({ prefix: "sparky-docs-ids-" });
      const store = yield* DocsStore.DocsStoreService.pipe(Effect.provide(storeLayer(baseDir)));

      const error = yield* store.read({ id: "../../secrets" }).pipe(Effect.flip);
      expect(error).toMatchObject({ _tag: "DocsError", operation: "read" });
      expect(error.message).toContain("was not found");
    }),
  );

  it.effect("skips a corrupt document in list but reports it when read directly", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const baseDir = yield* fileSystem.makeTempDirectoryScoped({ prefix: "sparky-docs-corrupt-" });
      const store = yield* DocsStore.DocsStoreService.pipe(Effect.provide(storeLayer(baseDir)));
      const valid = yield* store.create({ title: "Valid" });

      const stateDir = yield* ServerConfig.ServerConfig.pipe(
        Effect.provide(ServerConfig.ServerConfig.layerTest(process.cwd(), baseDir)),
        Effect.map((config) => config.stateDir),
      );
      const corruptId = "00000000-0000-4000-8000-000000000000";
      yield* Effect.promise(() =>
        NodeFSP.writeFile(
          NodePath.join(stateDir, "docs", `${corruptId}.json`),
          '{"id":',
          "utf8",
        ),
      );

      expect((yield* store.list()).docs.map((doc) => doc.id)).toEqual([valid.id]);
      const error = yield* store.read({ id: corruptId }).pipe(Effect.flip);
      expect(error.message).toContain("not valid JSON");
    }),
  );

  it.effect("rejects titles longer than the contract limit", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const baseDir = yield* fileSystem.makeTempDirectoryScoped({ prefix: "sparky-docs-title-" });
      const store = yield* DocsStore.DocsStoreService.pipe(Effect.provide(storeLayer(baseDir)));

      const error = yield* store.create({ title: "x".repeat(201) }).pipe(Effect.flip);
      expect(error).toMatchObject({ _tag: "DocsError", operation: "create" });
      expect(error.message).toContain("at most 200 characters");
    }),
  );
});
