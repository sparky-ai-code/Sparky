// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalDateInEffect:off
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import {
  DOCS_MAX_MARKDOWN_CHARS,
  DOCS_MAX_TITLE_CHARS,
  Doc,
  DocSummary,
  DocsCreateInput,
  DocsError,
  DocsListResult,
  DocsReadInput,
  DocsUpdateInput,
} from "@sparky/contracts";

import * as ServerConfig from "./config.ts";

// Documents live in Sparky's userdata folder, one JSON file per document.
const DOCS_DIRECTORY_NAME = "docs";
const DOCS_LIST_READ_CONCURRENCY = 4;
const DOC_FILE_EXTENSION = ".json";
const DEFAULT_TITLE = "Untitled document";
const DOC_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export class DocsStoreService extends Context.Service<
  DocsStoreService,
  {
    readonly list: () => Effect.Effect<DocsListResult, DocsError>;
    readonly read: (input: DocsReadInput) => Effect.Effect<Doc, DocsError>;
    readonly create: (input: DocsCreateInput) => Effect.Effect<Doc, DocsError>;
    readonly update: (input: DocsUpdateInput) => Effect.Effect<Doc, DocsError>;
  }
>()("t3/docsStore/DocsStoreService") {}

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const docsDirectory = NodePath.join(config.stateDir, DOCS_DIRECTORY_NAME);
  const writeSemaphore = yield* Semaphore.make(1);

  const run = <A>(operation: string, body: () => Promise<A>) =>
    Effect.tryPromise({
      try: body,
      catch: (cause) => docsError(operation, cause),
    });

  const list = () => run("list", () => listDocs(docsDirectory));

  const read = (input: DocsReadInput) => run("read", () => loadDoc(docsDirectory, input.id));

  const create = (input: DocsCreateInput) =>
    writeSemaphore.withPermit(run("create", () => createDoc(docsDirectory, input)));

  const update = (input: DocsUpdateInput) =>
    writeSemaphore.withPermit(run("update", () => updateDoc(docsDirectory, input)));

  return { list, read, create, update };
});

export const layer = Layer.effect(DocsStoreService, make);

function docsError(operation: string, cause: unknown): DocsError {
  return new DocsError({
    operation,
    message: cause instanceof Error ? cause.message : String(cause),
  });
}

function docFilePath(docsDirectory: string, id: string): string {
  return NodePath.join(docsDirectory, `${id}${DOC_FILE_EXTENSION}`);
}

function isNotFound(cause: unknown): boolean {
  return (cause as NodeJS.ErrnoException | undefined)?.code === "ENOENT";
}

function normalizeTitle(title: string | undefined): string {
  const trimmed = (title ?? "").trim();
  return trimmed.length > 0 ? trimmed : DEFAULT_TITLE;
}

function assertWithinLimits(title: string, markdown: string): void {
  if (title.length > DOCS_MAX_TITLE_CHARS) {
    throw new Error(`Document titles can be at most ${DOCS_MAX_TITLE_CHARS} characters.`);
  }
  if (markdown.length > DOCS_MAX_MARKDOWN_CHARS) {
    throw new Error(
      `Documents can be at most ${DOCS_MAX_MARKDOWN_CHARS.toLocaleString("en-US")} characters, including embedded images.`,
    );
  }
}

function decodeStoredDoc(raw: string, id: string): Doc {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`Document '${id}' is not valid JSON.`);
  }
  if (!Schema.is(Doc)(parsed)) {
    throw new Error(`Document '${id}' has an unexpected shape.`);
  }
  return parsed;
}

async function loadDoc(docsDirectory: string, id: string): Promise<Doc> {
  // Ids are generated as UUIDs; anything else is rejected before it reaches the filesystem.
  if (!DOC_ID_PATTERN.test(id)) {
    throw new Error(`Document '${id}' was not found.`);
  }
  let raw: string;
  try {
    raw = await NodeFSP.readFile(docFilePath(docsDirectory, id), "utf8");
  } catch (cause) {
    if (isNotFound(cause)) {
      throw new Error(`Document '${id}' was not found.`);
    }
    throw cause;
  }
  return decodeStoredDoc(raw, id);
}

async function listDocs(docsDirectory: string): Promise<DocsListResult> {
  let names: string[];
  try {
    names = await NodeFSP.readdir(docsDirectory);
  } catch (cause) {
    if (isNotFound(cause)) {
      return { docs: [] };
    }
    throw cause;
  }

  const summaries: Array<DocSummary | undefined> = new Array(names.length);
  let next = 0;
  const readSummaries = async () => {
    while (next < names.length) {
      const index = next++;
      const name = names[index]!;
      if (!name.endsWith(DOC_FILE_EXTENSION)) continue;
      const id = name.slice(0, -DOC_FILE_EXTENSION.length);
      if (!DOC_ID_PATTERN.test(id)) continue;
      // One unreadable file should not hide every other document, so skip it.
      try {
        const raw = await NodeFSP.readFile(NodePath.join(docsDirectory, name), "utf8");
        const doc = decodeStoredDoc(raw, id);
        summaries[index] = {
          id: doc.id,
          title: doc.title,
          createdAt: doc.createdAt,
          updatedAt: doc.updatedAt,
        };
      } catch {
        continue;
      }
    }
  };
  // Bound concurrently materialized document bodies while preserving readdir
  // order for equal updatedAt timestamps even if individual reads finish out of order.
  await Promise.all(
    Array.from({ length: Math.min(names.length, DOCS_LIST_READ_CONCURRENCY) }, readSummaries),
  );
  const docs = summaries.filter((summary) => summary !== undefined);
  docs.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  return { docs };
}

async function writeDoc(docsDirectory: string, doc: Doc): Promise<void> {
  await NodeFSP.mkdir(docsDirectory, { recursive: true });
  const target = docFilePath(docsDirectory, doc.id);
  // Write a complete temporary file first so a crash never leaves a half-written document.
  const temporary = `${target}.${NodeCrypto.randomUUID()}.tmp`;
  await NodeFSP.writeFile(temporary, `${JSON.stringify(doc, null, 2)}\n`, "utf8");
  await NodeFSP.rename(temporary, target);
}

async function createDoc(docsDirectory: string, input: DocsCreateInput): Promise<Doc> {
  const title = normalizeTitle(input.title);
  const markdown = input.markdown ?? "";
  assertWithinLimits(title, markdown);
  const now = new Date().toISOString();
  const doc: Doc = {
    id: NodeCrypto.randomUUID(),
    title,
    markdown,
    createdAt: now,
    updatedAt: now,
  };
  await writeDoc(docsDirectory, doc);
  return doc;
}

async function updateDoc(docsDirectory: string, input: DocsUpdateInput): Promise<Doc> {
  const existing = await loadDoc(docsDirectory, input.id);
  const next: Doc = {
    ...existing,
    title: input.title === undefined ? existing.title : normalizeTitle(input.title),
    markdown: input.markdown ?? existing.markdown,
    updatedAt: new Date().toISOString(),
  };
  assertWithinLimits(next.title, next.markdown);
  await writeDoc(docsDirectory, next);
  return next;
}
