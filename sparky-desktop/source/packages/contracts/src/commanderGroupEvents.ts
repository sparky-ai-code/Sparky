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

/**
 * A tapback on a message in the group, left by a Commander or by the user.
 * - `commanderId` is the Commander that left it, or null when the user did.
 * - `removed: true` cancels an earlier tapback of the same kind by the same reactor
 *   (the user tapping it again). Absent or false means the tapback was added.
 */
export const CommanderGroupReactionEvent = Schema.Struct({
  type: Schema.Literal("reaction"),
  id: Schema.String,
  groupId: Schema.String,
  targetMessageId: Schema.String,
  commanderId: Schema.NullOr(Schema.String),
  tapback: CommanderGroupTapback,
  removed: Schema.optional(Schema.Boolean),
  createdAt: Schema.String,
});
export type CommanderGroupReactionEvent = typeof CommanderGroupReactionEvent.Type;

export const CommanderGroupEvent = Schema.Union([
  CommanderGroupMessageEvent,
  CommanderGroupReactionEvent,
]);
export type CommanderGroupEvent = typeof CommanderGroupEvent.Type;
