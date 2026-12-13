import * as Schema from "effect/Schema";

import {
  CommanderGroupEvent,
  CommanderGroupMessageEvent,
  CommanderGroupReactionEvent,
  CommanderGroupTapback,
} from "./commanderGroupEvents.ts";

/** Longest group name, in characters, after trimming. */
export const COMMANDER_GROUP_NAME_MAX_CHARS = 60;
/** Most commanders one group can hold. A commander may sit in many groups. */
export const COMMANDER_GROUP_MAX_MEMBERS = 200;

/**
 * A named set of Commanders. Members are Commander thread ids. A Commander can
 * belong to more than one group. The server checks names and ids on write.
 */
export const CommanderGroupRecord = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  commanderIds: Schema.Array(Schema.String),
});
export type CommanderGroupRecord = typeof CommanderGroupRecord.Type;

export const CommanderGroupListResult = Schema.Struct({
  groups: Schema.Array(CommanderGroupRecord),
});
export type CommanderGroupListResult = typeof CommanderGroupListResult.Type;

export const CommanderGroupCreateInput = Schema.Struct({
  name: Schema.String,
  /** Commanders picked in the create pop-up. May be empty; duplicates are dropped. */
  commanderIds: Schema.Array(Schema.String),
});
export type CommanderGroupCreateInput = typeof CommanderGroupCreateInput.Type;

export const CommanderGroupRenameInput = Schema.Struct({
  groupId: Schema.String,
  name: Schema.String,
});
export type CommanderGroupRenameInput = typeof CommanderGroupRenameInput.Type;

/** Used by both add and remove. Adding a member already in the group is a no-op. */
export const CommanderGroupMembersInput = Schema.Struct({
  groupId: Schema.String,
  commanderIds: Schema.Array(Schema.String),
});
export type CommanderGroupMembersInput = typeof CommanderGroupMembersInput.Type;

export const CommanderGroupDeleteInput = Schema.Struct({
  groupId: Schema.String,
});
export type CommanderGroupDeleteInput = typeof CommanderGroupDeleteInput.Type;

/** The user sends a message to every member Commander it relates to. */
/** Returns the user message as stored. Commander acknowledgments and replies arrive on the event stream. */
export const CommanderGroupSendMessageResult = CommanderGroupMessageEvent;

export const CommanderGroupSendMessageInput = Schema.Struct({
  groupId: Schema.String,
  text: Schema.String,
});
export type CommanderGroupSendMessageInput = typeof CommanderGroupSendMessageInput.Type;

/**
 * The user taps a tapback on a message. Tapping the same tapback on the same message
 * again removes it. Returns the stored reaction event (with `removed` set on a removal).
 */
export const CommanderGroupReactInput = Schema.Struct({
  groupId: Schema.String,
  messageId: Schema.String,
  emoji: CommanderGroupTapback,
});
export type CommanderGroupReactInput = typeof CommanderGroupReactInput.Type;

export const CommanderGroupReactResult = CommanderGroupReactionEvent;

/**
 * Reads the group transcript. `cursor` is the position a previous call returned as
 * `nextCursor`; omit it to read from the start.
 */
export const CommanderGroupListMessagesInput = Schema.Struct({
  groupId: Schema.String,
  cursor: Schema.optional(Schema.String),
});
export type CommanderGroupListMessagesInput = typeof CommanderGroupListMessagesInput.Type;

export const CommanderGroupListMessagesResult = Schema.Struct({
  /** Message and reaction events, oldest first, from the cursor on. */
  events: Schema.Array(CommanderGroupEvent),
  /** Pass this back as `cursor` to read only events added after this call. */
  nextCursor: Schema.String,
});
export type CommanderGroupListMessagesResult = typeof CommanderGroupListMessagesResult.Type;
