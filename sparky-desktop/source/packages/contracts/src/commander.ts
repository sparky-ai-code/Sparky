import * as Schema from "effect/Schema";

/**
 * Built-in icon set a Commander can use instead of the provider icon.
 * Every name must exist in lucide-react; the web app maps these names to
 * components. Keep this list in sync with the web icon map.
 */
export const COMMANDER_LUCIDE_ICON_NAMES = [
  "bot",
  "brain",
  "rocket",
  "terminal",
  "wand-sparkles",
  "shield",
  "compass",
  "crown",
  "zap",
  "star",
  "flame",
  "cpu",
  "globe",
  "book-open",
  "code",
  "sparkles",
  "heart",
  "lightbulb",
] as const;
export const CommanderLucideIconName = Schema.Literals(COMMANDER_LUCIDE_ICON_NAMES);
export type CommanderLucideIconName = typeof CommanderLucideIconName.Type;

/** Uploaded icons are resized to a small square on the client; the server caps the size. */
export const COMMANDER_IMAGE_ICON_MAX_BYTES = 256 * 1024;
export const COMMANDER_IMAGE_ICON_MIME_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

export const CommanderIconInput = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("lucide"),
    name: CommanderLucideIconName,
  }),
  Schema.Struct({
    kind: Schema.Literal("image"),
    /** A `data:image/png|jpeg|webp;base64,...` URL. */
    dataUrl: Schema.String,
  }),
]);
export type CommanderIconInput = typeof CommanderIconInput.Type;

export const CommanderIcon = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("lucide"),
    name: CommanderLucideIconName,
  }),
  Schema.Struct({
    kind: Schema.Literal("image"),
    /** Data URL of the stored icon, resolved by the server when the record is read. */
    dataUrl: Schema.String,
  }),
]);
export type CommanderIcon = typeof CommanderIcon.Type;

/** Who started the thread, and who asks for the promotion. */
export const CommanderActor = Schema.Literals(["user", "commander"]);
export type CommanderActor = typeof CommanderActor.Type;

export const CommanderRecord = Schema.Struct({
  threadId: Schema.String,
  icon: CommanderIcon,
  promotedAt: Schema.String,
  promotedBy: CommanderActor,
  /** False after un-command. The memory file and activity log are kept. */
  active: Schema.Boolean,
  /** Set on a backed-up thread: the Commander thread that replaced it by re-command. */
  replacedBy: Schema.optional(Schema.String),
  /** Set on a regenerated thread: the Commander thread it replaced. */
  replaces: Schema.optional(Schema.String),
});
export type CommanderRecord = typeof CommanderRecord.Type;

export const CommanderRecommandResult = Schema.Struct({
  /** The Commander thread that was backed up. */
  threadId: Schema.String,
  /** The new Commander thread that replaces it. */
  newThreadId: Schema.String,
});
export type CommanderRecommandResult = typeof CommanderRecommandResult.Type;

export const CommanderRecommandEvent = Schema.Struct({
  commanderId: Schema.String,
  status: Schema.Literals(["running", "done", "failed"]),
  /** Set on "done": the new Commander thread. */
  newThreadId: Schema.optional(Schema.String),
  /** Set on "failed": why it failed. */
  message: Schema.optional(Schema.String),
  recordedAt: Schema.String,
});
export type CommanderRecommandEvent = typeof CommanderRecommandEvent.Type;

export const CommanderPromoteInput = Schema.Struct({
  threadId: Schema.String,
  icon: Schema.optional(CommanderIconInput),
  /** Who is asking. A Commander may promote only threads it created. */
  actor: CommanderActor,
  /** Who started the thread. Defaults to "user" when omitted. */
  threadOrigin: Schema.optional(CommanderActor),
});
export type CommanderPromoteInput = typeof CommanderPromoteInput.Type;

export const CommanderSetIconInput = Schema.Struct({
  threadId: Schema.String,
  icon: CommanderIconInput,
});
export type CommanderSetIconInput = typeof CommanderSetIconInput.Type;

export const CommanderThreadInput = Schema.Struct({
  threadId: Schema.String,
});
export type CommanderThreadInput = typeof CommanderThreadInput.Type;

export const CommanderDeleteInput = Schema.Struct({
  threadId: Schema.String,
  /** Three separate choices. Each defaults to keeping the data. */
  deleteMemory: Schema.Boolean,
  deleteActivityLog: Schema.Boolean,
  deleteBackgroundThreads: Schema.Boolean,
});
export type CommanderDeleteInput = typeof CommanderDeleteInput.Type;

export const CommanderDeleteResult = Schema.Struct({
  deleted: Schema.Boolean,
  memoryDeleted: Schema.Boolean,
  activityLogDeleted: Schema.Boolean,
  backgroundThreadsDeleted: Schema.Array(Schema.String),
  /** Background threads that could not be deleted. They are reported, not hidden. */
  backgroundThreadsFailed: Schema.Array(Schema.String),
});
export type CommanderDeleteResult = typeof CommanderDeleteResult.Type;

export const CommanderMemoryStatus = Schema.Literals(["ok", "missing", "unreadable"]);
export type CommanderMemoryStatus = typeof CommanderMemoryStatus.Type;

export const CommanderMemoryReadResult = Schema.Struct({
  status: CommanderMemoryStatus,
  content: Schema.String,
  message: Schema.optional(Schema.String),
});
export type CommanderMemoryReadResult = typeof CommanderMemoryReadResult.Type;

export const CommanderMemoryWriteInput = Schema.Struct({
  threadId: Schema.String,
  content: Schema.String,
});
export type CommanderMemoryWriteInput = typeof CommanderMemoryWriteInput.Type;

export const CommanderActivityEntry = Schema.Struct({
  id: Schema.String,
  recordedAt: Schema.String,
  kind: Schema.Literals(["background-thread", "action"]),
  /** The trigger or request that started the work. */
  request: Schema.String,
  backgroundThreadId: Schema.optional(Schema.String),
  finishedAt: Schema.optional(Schema.String),
  matched: Schema.optional(Schema.Boolean),
  silentRetries: Schema.Int,
  escalated: Schema.Boolean,
  note: Schema.optional(Schema.String),
  /** Inbox message this row belongs to. Status changes for one message share this id. */
  inboxMessageId: Schema.optional(Schema.String),
  inboxStatus: Schema.optional(Schema.Literals(["queued", "handling", "done", "failed"])),
});
export type CommanderActivityEntry = typeof CommanderActivityEntry.Type;

// A crew summary never carries agent prompts, messages, outputs, or provider errors.
export const CommanderCrewMember = Schema.Struct({
  threadId: Schema.String,
  title: Schema.String,
  model: Schema.String,
  updatedAt: Schema.String,
  kind: Schema.Literals(["background", "watched"]),
  status: Schema.Literals([
    "approval",
    "input",
    "review",
    "failed",
    "running",
    "starting",
    "done",
    "stopped",
    "idle",
  ]),
});
export type CommanderCrewMember = typeof CommanderCrewMember.Type;

export const CommanderActivityListInput = Schema.Struct({
  includeCrew: Schema.optional(Schema.Boolean),
  threadId: Schema.String,
  limit: Schema.optional(Schema.Int),
});
export type CommanderActivityListInput = typeof CommanderActivityListInput.Type;

export const CommanderActivityListResult = Schema.Struct({
  entries: Schema.Array(CommanderActivityEntry),
  /** Absent on older servers or when not requested. Empty means there is no crew. */
  crew: Schema.optional(Schema.Array(CommanderCrewMember)),
});
export type CommanderActivityListResult = typeof CommanderActivityListResult.Type;

export const CommanderListResult = Schema.Struct({
  commanders: Schema.Array(CommanderRecord),
});
export type CommanderListResult = typeof CommanderListResult.Type;

export class CommanderError extends Schema.TaggedErrorClass<CommanderError>()("CommanderError", {
  operation: Schema.String,
  /**
   * "approval-required": the actor may not do this without asking the user first.
   * "invalid-input": the request is malformed (bad icon, bad thread id, too big).
   * "not-found": no Commander (or archive) exists for the thread.
   * "storage": the files on disk could not be read or written.
   */
  reason: Schema.Literals(["approval-required", "invalid-input", "not-found", "storage"]),
  message: Schema.String,
}) {}
