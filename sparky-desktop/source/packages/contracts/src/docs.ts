import * as Schema from "effect/Schema";

/** Local, editable Markdown documents stored in Sparky's userdata folder. */
export const DOCS_MAX_TITLE_CHARS = 200;
/** Inline images are stored as data URLs inside the Markdown, so this bounds the file size. */
export const DOCS_MAX_MARKDOWN_CHARS = 8_000_000;

export const DocSummary = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  createdAt: Schema.String,
  updatedAt: Schema.String,
});
export type DocSummary = typeof DocSummary.Type;

export const Doc = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  markdown: Schema.String,
  createdAt: Schema.String,
  updatedAt: Schema.String,
});
export type Doc = typeof Doc.Type;

export const DocsListResult = Schema.Struct({
  docs: Schema.Array(DocSummary),
});
export type DocsListResult = typeof DocsListResult.Type;

export const DocsCreateInput = Schema.Struct({
  title: Schema.optional(Schema.String),
  markdown: Schema.optional(Schema.String),
});
export type DocsCreateInput = typeof DocsCreateInput.Type;

export const DocsReadInput = Schema.Struct({
  id: Schema.String,
});
export type DocsReadInput = typeof DocsReadInput.Type;

export const DocsUpdateInput = Schema.Struct({
  id: Schema.String,
  title: Schema.optional(Schema.String),
  markdown: Schema.optional(Schema.String),
});
export type DocsUpdateInput = typeof DocsUpdateInput.Type;

export class DocsError extends Schema.TaggedErrorClass<DocsError>()("DocsError", {
  operation: Schema.String,
  message: Schema.String,
}) {}
