import * as Schema from "effect/Schema";

/**
 * Local whiteboards: an infinite canvas stored as JSON in Sparky's userdata
 * folder. Nothing here is synced to a cloud service.
 */

/** Monochrome-first: "ink" is the default, "muted" recedes, "accent" marks emphasis. */
export const WhiteboardTone = Schema.Literals(["ink", "muted", "accent"]);
export type WhiteboardTone = typeof WhiteboardTone.Type;

export const WhiteboardPoint = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
});
export type WhiteboardPoint = typeof WhiteboardPoint.Type;

export const WhiteboardShape = Schema.Struct({
  id: Schema.String,
  type: Schema.Literals(["rectangle", "ellipse"]),
  x: Schema.Number,
  y: Schema.Number,
  width: Schema.Number,
  height: Schema.Number,
  tone: WhiteboardTone,
});
export type WhiteboardShape = typeof WhiteboardShape.Type;

export const WhiteboardConnector = Schema.Struct({
  id: Schema.String,
  type: Schema.Literals(["line", "arrow"]),
  start: WhiteboardPoint,
  end: WhiteboardPoint,
  tone: WhiteboardTone,
});
export type WhiteboardConnector = typeof WhiteboardConnector.Type;

export const WhiteboardStroke = Schema.Struct({
  id: Schema.String,
  type: Schema.Literals(["stroke"]),
  points: Schema.Array(WhiteboardPoint),
  tone: WhiteboardTone,
});
export type WhiteboardStroke = typeof WhiteboardStroke.Type;

export const WhiteboardText = Schema.Struct({
  id: Schema.String,
  type: Schema.Literals(["text"]),
  x: Schema.Number,
  y: Schema.Number,
  text: Schema.String,
  tone: WhiteboardTone,
});
export type WhiteboardText = typeof WhiteboardText.Type;

export const WhiteboardElement = Schema.Union([
  WhiteboardShape,
  WhiteboardConnector,
  WhiteboardStroke,
  WhiteboardText,
]);
export type WhiteboardElement = typeof WhiteboardElement.Type;

/** Pan offset in canvas units and zoom factor, saved with the board. */
export const WhiteboardCamera = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
  zoom: Schema.Number,
});
export type WhiteboardCamera = typeof WhiteboardCamera.Type;

export const Whiteboard = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  elements: Schema.Array(WhiteboardElement),
  camera: WhiteboardCamera,
  createdAt: Schema.String,
  updatedAt: Schema.String,
});
export type Whiteboard = typeof Whiteboard.Type;

export const WhiteboardSummary = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  elementCount: Schema.Int,
  updatedAt: Schema.String,
});
export type WhiteboardSummary = typeof WhiteboardSummary.Type;

export const WhiteboardListResult = Schema.Struct({
  whiteboards: Schema.Array(WhiteboardSummary),
});
export type WhiteboardListResult = typeof WhiteboardListResult.Type;

export const WhiteboardCreateInput = Schema.Struct({
  title: Schema.optional(Schema.String),
});
export type WhiteboardCreateInput = typeof WhiteboardCreateInput.Type;

export const WhiteboardReadInput = Schema.Struct({
  id: Schema.String,
});
export type WhiteboardReadInput = typeof WhiteboardReadInput.Type;

/** Replaces the whole element list; the client saves the full board state. */
export const WhiteboardUpdateInput = Schema.Struct({
  id: Schema.String,
  title: Schema.optional(Schema.String),
  elements: Schema.Array(WhiteboardElement),
  camera: Schema.optional(WhiteboardCamera),
});
export type WhiteboardUpdateInput = typeof WhiteboardUpdateInput.Type;

export const WhiteboardDeleteInput = Schema.Struct({
  id: Schema.String,
});
export type WhiteboardDeleteInput = typeof WhiteboardDeleteInput.Type;

export const WhiteboardDeleteResult = Schema.Struct({
  deleted: Schema.Boolean,
});
export type WhiteboardDeleteResult = typeof WhiteboardDeleteResult.Type;

export class WhiteboardError extends Schema.TaggedErrorClass<WhiteboardError>()(
  "WhiteboardError",
  {
    operation: Schema.String,
    message: Schema.String,
  },
) {}
