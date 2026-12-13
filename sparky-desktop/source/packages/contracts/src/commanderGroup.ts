import * as Schema from "effect/Schema";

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
