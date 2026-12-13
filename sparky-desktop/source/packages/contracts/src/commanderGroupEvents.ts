import * as Schema from "effect/Schema";

/**
 * Events a Commander group view shows. A group's transcript is a list of these,
 * in the order they happened. Only `message` and `reaction` events reach the view:
 * tool calls and other turn activity never do.
 */

/** The tapback reactions a Commander can leave on a message. */
export const COMMANDER_GROUP_TAPBACKS = [
  "love",
  "like",
  "dislike",
  "laugh",
  "emphasize",
  "question",
] as const;
export const CommanderGroupTapback = Schema.Literals(COMMANDER_GROUP_TAPBACKS);
export type CommanderGroupTapback = typeof CommanderGroupTapback.Type;

export const CommanderGroupAuthor = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("user") }),
  Schema.Struct({ kind: Schema.Literal("commander"), commanderId: Schema.String }),
]);
export type CommanderGroupAuthor = typeof CommanderGroupAuthor.Type;

/**
 * A chat message in a group.
 * - `user`: a message the user sent to the group.
 * - `ack`: a Commander's one-line acknowledgment, sent when it takes a task.
 * - `reply`: a Commander's reply or its result once the work finishes.
 */
export const CommanderGroupMessageEvent = Schema.Struct({
  type: Schema.Literal("message"),
  id: Schema.String,
  groupId: Schema.String,
  author: CommanderGroupAuthor,
  text: Schema.String,
  role: Schema.Literals(["user", "ack", "reply"]),
  /** The message this one answers, or null. */
  replyToId: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
});
export type CommanderGroupMessageEvent = typeof CommanderGroupMessageEvent.Type;

/** A tapback a Commander leaves on a message in the group. */
export const CommanderGroupReactionEvent = Schema.Struct({
  type: Schema.Literal("reaction"),
  id: Schema.String,
  groupId: Schema.String,
  targetMessageId: Schema.String,
  commanderId: Schema.String,
  tapback: CommanderGroupTapback,
  createdAt: Schema.String,
});
export type CommanderGroupReactionEvent = typeof CommanderGroupReactionEvent.Type;

export const CommanderGroupEvent = Schema.Union([
  CommanderGroupMessageEvent,
  CommanderGroupReactionEvent,
]);
export type CommanderGroupEvent = typeof CommanderGroupEvent.Type;
