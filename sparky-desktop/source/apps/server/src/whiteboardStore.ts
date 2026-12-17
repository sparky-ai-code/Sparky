// @effect-diagnostics nodeBuiltinImport:off globalDateInEffect:off
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import {
  Whiteboard,
  WhiteboardCreateInput,
  WhiteboardDeleteInput,
  WhiteboardDeleteResult,
  WhiteboardError,
  WhiteboardListResult,
  WhiteboardReadInput,
  WhiteboardSummary,
  WhiteboardUpdateInput,
} from "@sparky/contracts";
import * as ServerConfig from "./config.ts";

const FILE_VERSION = 1;
const FILE_EXTENSION = ".json";
const LIST_READ_CONCURRENCY = 4;
const DEFAULT_TITLE = "Untitled whiteboard";
const DEFAULT_CAMERA = { x: 0, y: 0, zoom: 1 } as const;
const MAX_TITLE_CHARS = 200;
const MAX_ELEMENTS = 5_000;
const MAX_TEXT_CHARS = 10_000;
const MAX_STROKE_POINTS = 10_000;
const MIN_ZOOM = 0.05;
const MAX_ZOOM = 20;
const WHITEBOARD_ID_PATTERN = /^[A-Za-z0-9-]{1,64}$/;
const ELEMENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

const decodeWhiteboardExit = Schema.decodeUnknownExit(Whiteboard);

export class WhiteboardStoreService extends Context.Service<
  WhiteboardStoreService,
  {
    readonly list: () => Effect.Effect<WhiteboardListResult, WhiteboardError>;
    readonly create: (input: WhiteboardCreateInput) => Effect.Effect<Whiteboard, WhiteboardError>;
    readonly read: (input: WhiteboardReadInput) => Effect.Effect<Whiteboard, WhiteboardError>;
    readonly update: (input: WhiteboardUpdateInput) => Effect.Effect<Whiteboard, WhiteboardError>;
    readonly remove: (
      input: WhiteboardDeleteInput,
    ) => Effect.Effect<WhiteboardDeleteResult, WhiteboardError>;
  }
>()("t3/whiteboardStore/WhiteboardStoreService") {}

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const directory = config.whiteboardsDir;
  const writeSemaphore = yield* Semaphore.make(1);

  const list = () =>
    Effect.gen(function* () {
      const { summaries, skipped } = yield* Effect.tryPromise({
        try: () => listWhiteboards(directory),
        catch: (cause) => whiteboardError("list", cause),
      });
      for (const id of skipped) {
        yield* Effect.logWarning("skipping unreadable whiteboard", { directory, id });
      }
      return { whiteboards: summaries };
    });

  const read = (input: WhiteboardReadInput) =>
    Effect.tryPromise({
      try: () => readWhiteboard(directory, input.id),
      catch: (cause) => whiteboardError("read", cause),
    });

  const create = (input: WhiteboardCreateInput) =>
    writeSemaphore.withPermit(
      Effect.tryPromise({
        try: async () => {
          const now = new Date().toISOString();
          const whiteboard: Whiteboard = {
            id: NodeCrypto.randomUUID(),
            title: normalizeTitle(input.title),
            elements: [],
            camera: { ...DEFAULT_CAMERA },
            createdAt: now,
            updatedAt: now,
          };
          await writeWhiteboard(directory, whiteboard);
          return whiteboard;
        },
        catch: (cause) => whiteboardError("create", cause),
      }),
    );

  const update = (input: WhiteboardUpdateInput) =>
    writeSemaphore.withPermit(
      Effect.tryPromise({
        try: async () => {
          const existing = await readWhiteboard(directory, input.id);
          const next: Whiteboard = {
            ...existing,
            title: input.title === undefined ? existing.title : normalizeTitle(input.title),
            elements: input.elements,
            camera: input.camera ?? existing.camera,
            updatedAt: new Date().toISOString(),
          };
          validateWhiteboard(next);
          await writeWhiteboard(directory, next);
          return next;
        },
        catch: (cause) => whiteboardError("update", cause),
      }),
    );

  const remove = (input: WhiteboardDeleteInput) =>
    writeSemaphore.withPermit(
      Effect.tryPromise({
        try: async () => {
          const path = whiteboardPath(directory, input.id);
          try {
            await NodeFSP.rm(path);
            return { deleted: true };
          } catch (error) {
            if (isNotFound(error)) return { deleted: false };
            throw error;
          }
        },
        catch: (cause) => whiteboardError("delete", cause),
      }),
    );

  return { list, read, create, update, remove };
});

export const layer = Layer.effect(WhiteboardStoreService, make);

async function listWhiteboards(
  directory: string,
): Promise<{ readonly summaries: ReadonlyArray<WhiteboardSummary>; readonly skipped: string[] }> {
  let names: ReadonlyArray<string>;
  try {
    names = await NodeFSP.readdir(directory);
  } catch (error) {
    if (isNotFound(error)) return { summaries: [], skipped: [] };
    throw error;
  }
  const summaries: WhiteboardSummary[] = [];
  const skipped: string[] = [];
  const ids: string[] = [];
  for (const name of names) {
    if (!name.endsWith(FILE_EXTENSION)) continue;
    const id = name.slice(0, -FILE_EXTENSION.length);
    if (WHITEBOARD_ID_PATTERN.test(id)) ids.push(id);
  }

  for (let start = 0; start < ids.length; start += LIST_READ_CONCURRENCY) {
    const batch = ids.slice(start, start + LIST_READ_CONCURRENCY);
    const results = await Promise.all(
      batch.map(async (id): Promise<{ id: string; summary: WhiteboardSummary | null }> => {
        try {
          const whiteboard = await readWhiteboard(directory, id);
          return {
            id,
            summary: {
              id: whiteboard.id,
              title: whiteboard.title,
              elementCount: whiteboard.elements.length,
              updatedAt: whiteboard.updatedAt,
            },
          };
        } catch {
          return { id, summary: null };
        }
      }),
    );
    // Promise.all keeps the directory's order for tied timestamps and warnings.
    for (const { id, summary } of results) {
      if (summary === null) skipped.push(id);
      else summaries.push(summary);
    }
  }
  summaries.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
  return { summaries, skipped };
}

async function readWhiteboard(directory: string, id: string): Promise<Whiteboard> {
  const path = whiteboardPath(directory, id);
  let raw: string;
  try {
    raw = await NodeFSP.readFile(path, "utf8");
  } catch (error) {
    if (isNotFound(error)) throw new Error(`Whiteboard '${id}' was not found.`, { cause: error });
    throw error;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (cause) {
    throw new Error(`Whiteboard '${id}' contains invalid JSON.`, { cause });
  }
  if (!isRecord(parsed) || parsed.version !== FILE_VERSION) {
    throw new Error(`Whiteboard '${id}' has an unsupported format.`);
  }
  const decoded = decodeWhiteboardExit(parsed.whiteboard);
  if (decoded._tag === "Failure" || decoded.value.id !== id) {
    throw new Error(`Whiteboard '${id}' is invalid.`);
  }
  return decoded.value;
}

async function writeWhiteboard(directory: string, whiteboard: Whiteboard): Promise<void> {
  validateWhiteboard(whiteboard);
  await NodeFSP.mkdir(directory, { recursive: true });
  const path = whiteboardPath(directory, whiteboard.id);
  const temporary = `${path}.${NodeCrypto.randomUUID()}.tmp`;
  await NodeFSP.writeFile(
    temporary,
    `${JSON.stringify({ version: FILE_VERSION, whiteboard }, null, 2)}\n`,
    "utf8",
  );
  try {
    await NodeFSP.rename(temporary, path);
  } catch (error) {
    await NodeFSP.rm(temporary, { force: true });
    throw error;
  }
}

function whiteboardPath(directory: string, id: string): string {
  if (!WHITEBOARD_ID_PATTERN.test(id)) {
    throw new Error(`Whiteboard id '${id}' is invalid.`);
  }
  return NodePath.join(directory, `${id}${FILE_EXTENSION}`);
}

function normalizeTitle(title: string | undefined): string {
  const trimmed = (title ?? "").trim().slice(0, MAX_TITLE_CHARS);
  return trimmed || DEFAULT_TITLE;
}

function validateWhiteboard(whiteboard: Whiteboard): void {
  if (whiteboard.title.length > MAX_TITLE_CHARS) {
    throw new Error(`Whiteboard title is too long (maximum ${MAX_TITLE_CHARS} characters).`);
  }
  if (whiteboard.elements.length > MAX_ELEMENTS) {
    throw new Error(`Whiteboard has too many elements (maximum ${MAX_ELEMENTS}).`);
  }
  const { zoom } = whiteboard.camera;
  if (!Number.isFinite(zoom) || zoom < MIN_ZOOM || zoom > MAX_ZOOM) {
    throw new Error(`Whiteboard zoom must be between ${MIN_ZOOM} and ${MAX_ZOOM}.`);
  }
  const seen = new Set<string>();
  for (const element of whiteboard.elements) {
    if (!ELEMENT_ID_PATTERN.test(element.id)) {
      throw new Error(`Whiteboard element id '${element.id}' is invalid.`);
    }
    if (seen.has(element.id)) {
      throw new Error(`Whiteboard element id '${element.id}' is duplicated.`);
    }
    seen.add(element.id);
    if (element.type === "text" && element.text.length > MAX_TEXT_CHARS) {
      throw new Error(`Whiteboard text is too long (maximum ${MAX_TEXT_CHARS} characters).`);
    }
    if (element.type === "stroke" && element.points.length > MAX_STROKE_POINTS) {
      throw new Error(`Whiteboard stroke has too many points (maximum ${MAX_STROKE_POINTS}).`);
    }
  }
}

function whiteboardError(operation: string, cause: unknown): WhiteboardError {
  return new WhiteboardError({
    operation,
    message: cause instanceof Error ? cause.message : String(cause),
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNotFound(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
