import type {
  EnvironmentProject,
  EnvironmentThread,
  EnvironmentThreadShell,
} from "@sparky/client-runtime/state/shell";
import {
  MessageId,
  type EnvironmentId,
  type ScopedThreadRef,
  type TurnId,
} from "@sparky/contracts";
import * as Schema from "effect/Schema";
import { isLatestTurnSettled } from "../../session-logic";

type Project = Pick<EnvironmentProject, "id" | "environmentId" | "title">;
type Shell = Pick<
  EnvironmentThreadShell,
  | "id"
  | "environmentId"
  | "projectId"
  | "title"
  | "updatedAt"
  | "archivedAt"
  | "hidden"
  | "latestTurn"
  | "hasPendingUserInput"
  | "interactionMode"
  | "hasActionableProposedPlan"
> & {
  session: Pick<NonNullable<EnvironmentThreadShell["session"]>, "status" | "activeTurnId"> | null;
};
type Detail = Pick<
  EnvironmentThread,
  | "id"
  | "environmentId"
  | "projectId"
  | "archivedAt"
  | "deletedAt"
  | "updatedAt"
  | "hiddenTurnIds"
  | "pendingTurnHidden"
> & {
  messages: ReadonlyArray<
    Pick<
      EnvironmentThread["messages"][number],
      "id" | "turnId" | "role" | "hidden" | "streaming" | "updatedAt"
    >
  >;
  checkpoints: ReadonlyArray<
    Pick<
      EnvironmentThread["checkpoints"][number],
      "turnId" | "assistantMessageId" | "completedAt" | "status" | "checkpointTurnCount"
    >
  >;
};

export interface Chat {
  key: string;
  ref: ScopedThreadRef;
  projectKey: string;
  project: string;
  environment: string;
  shell: Shell;
}

type Signal = "question" | "plan" | "failure";
export type Entry = {
  chat: Chat;
  key: string;
  time: string;
} & ({ kind: Signal } | { kind: "result"; messageId: MessageId; ordinal?: number });

// IDs may contain separators. Keep opaque keys out of routes and never decode
// them to find chats: intersect preferences with the current visible list.
function key(...parts: string[]): string {
  return parts.map((part) => part.length + ":" + part).join("");
}

export function deviceKey(userId: string | null): string {
  return "sparky:catch-up:v1:" + (userId === null ? "local" : key("account", userId));
}

export function visibleChats(
  projects: ReadonlyArray<Project>,
  shells: ReadonlyArray<Shell>,
  live: ReadonlyMap<EnvironmentId, string>,
): Chat[] {
  const names = new Map(projects.map((p) => [key(p.environmentId, p.id), p.title]));
  const chats = new Map<string, Chat>();
  for (const shell of shells) {
    if (shell.hidden || shell.archivedAt !== null) continue;
    const projectKey = key(shell.environmentId, shell.projectId);
    const project = names.get(projectKey);
    const environment = live.get(shell.environmentId);
    if (project === undefined || environment === undefined) continue;
    const id = key(projectKey, shell.id);
    chats.set(id, {
      ref: { environmentId: shell.environmentId, threadId: shell.id },
      key: id,
      projectKey,
      project,
      environment,
      shell,
    });
  }
  return [...chats.values()];
}

// Only flags already surfaced by the sidebar. A question can coexist with a
// failed turn. Do not turn a request into an action, or infer one from text.
export function signals(chat: Chat): Entry[] {
  const shell = chat.shell;
  const turn = shell.latestTurn;
  const entries: Entry[] = [];
  const add = (kind: Signal, time: string) => {
    entries.push({ chat, kind, key: key(chat.key, kind, turn?.turnId ?? "", time), time });
  };
  if (shell.hasPendingUserInput) add("question", shell.updatedAt);
  const active =
    shell.session?.activeTurnId != null &&
    (shell.session.status === "running" || shell.session.status === "starting");
  const failed = shell.session?.status === "error" || (!active && turn?.state === "error");
  if (failed)
    add(
      "failure",
      turn?.state === "error" ? (turn.completedAt ?? shell.updatedAt) : shell.updatedAt,
    );
  if (
    !failed &&
    !shell.hasPendingUserInput &&
    shell.hasActionableProposedPlan &&
    shell.interactionMode === "plan" &&
    turn?.state === "completed" &&
    isLatestTurnSettled(turn, shell.session)
  ) {
    add("plan", turn.completedAt ?? shell.updatedAt);
  }
  return entries;
}

// Rebuild markers on demand from the loaded history, including missed
// checkpoints. Don't ascribe completion to an arbitrary assistant message.
export function results(
  chat: Chat,
  detail: Detail | null,
  live: boolean,
  reminders: Preferences["reminders"] = [],
): Entry[] | null {
  const shell = chat.shell;
  if (
    !live ||
    !detail ||
    shell.hidden ||
    shell.archivedAt !== null ||
    detail.id !== shell.id ||
    detail.environmentId !== shell.environmentId ||
    detail.projectId !== shell.projectId ||
    detail.updatedAt !== shell.updatedAt ||
    detail.archivedAt !== null ||
    detail.deletedAt !== null ||
    detail.pendingTurnHidden
  )
    return null;

  const hidden = new Set(detail.hiddenTurnIds);
  const visible = new Map<MessageId, Detail["messages"][number]>();
  for (const message of detail.messages) {
    if (message.turnId === null) continue;
    if (message.hidden) hidden.add(message.turnId);
    else if (message.role === "assistant" && !message.streaming) visible.set(message.id, message);
  }

  const latest = shell.latestTurn;
  const rows = new Map<TurnId, Entry>();
  const add = (
    turnId: TurnId,
    messageId: MessageId | null,
    time: string | null,
    ordinal: number,
  ) => {
    if (
      !time ||
      !messageId ||
      hidden.has(turnId) ||
      visible.get(messageId)?.turnId !== turnId ||
      shell.session?.activeTurnId === turnId
    )
      return;
    rows.set(turnId, {
      chat,
      kind: "result",
      key: key(chat.key, "result", turnId),
      time,
      messageId,
      ...(ordinal > 0 ? { ordinal } : {}),
    });
  };
  let latestOrdinal = 0;
  for (const checkpoint of detail.checkpoints) {
    if (checkpoint.turnId === latest?.turnId) latestOrdinal = checkpoint.checkpointTurnCount;
    else if (checkpoint.status !== "error") {
      add(
        checkpoint.turnId,
        checkpoint.assistantMessageId,
        checkpoint.completedAt,
        checkpoint.checkpointTurnCount,
      );
    }
  }
  if (latest?.state === "completed" && isLatestTurnSettled(latest, shell.session)) {
    add(latest.turnId, latest.assistantMessageId, latest.completedAt, latestOrdinal);
  }
  // A new question can replace the latest turn before its checkpoint exists.
  // Retain a previously selected reminder only if its exact visible assistant
  // message still matches this chat and turn. Never reconstruct missing text.
  for (const reminder of reminders) {
    if (reminder.chatKey !== chat.key) continue;
    const message = visible.get(reminder.messageId);
    if (
      !message?.turnId ||
      message.turnId === latest?.turnId ||
      reminder.key !== key(chat.key, "result", message.turnId) ||
      detail.checkpoints.some((checkpoint) => checkpoint.turnId === message.turnId)
    )
      continue;
    add(message.turnId, message.id, message.updatedAt, 0);
  }
  return [...rows.values()];
}

export function entrySearch(entry: Entry, focusRequestId: string) {
  return entry.kind === "result" ? { messageId: entry.messageId, focusRequestId } : {};
}

export const reasons = [
  "all",
  "question",
  "plan",
  "failure",
  "pending",
  "reviewed",
  "due",
  "later",
] as const;
const FilterSchema = Schema.Struct({
  project: Schema.String,
  reason: Schema.Literals(reasons),
  changed: Schema.Boolean,
});
export type Filter = typeof FilterSchema.Type;
export const allEntries: Filter = { project: "", reason: "all", changed: false };
export const MAX_CHATS = 5;

// Only user choices and stable IDs. No agent replies, titles, file paths or
// command payloads cross the persistence boundary.
export const CatchUpSchema = Schema.Struct({
  followed: Schema.Array(Schema.String),
  reviewed: Schema.Array(Schema.String),
  reminders: Schema.Array(
    Schema.Struct({
      key: Schema.String,
      chatKey: Schema.String,
      messageId: MessageId,
      at: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 253402300799999 })),
    }),
  ),
  acknowledged: Schema.Array(Schema.String),
  filters: Schema.Array(Schema.Struct({ name: Schema.String, filter: FilterSchema })),
});
export type Preferences = typeof CatchUpSchema.Type;
export const emptyPreferences: Preferences = {
  followed: [],
  reviewed: [],
  reminders: [],
  acknowledged: [],
  filters: [],
};

export function saveFilter(state: Preferences, name: string, filter: Filter): Preferences {
  const label = name.trim().slice(0, 48);
  if (!label) return state;
  return {
    ...state,
    filters: [...state.filters.filter((item) => item.name !== label), { name: label, filter }],
  };
}

export function review(state: Preferences, entry: Entry, reviewed: boolean): Preferences {
  if (entry.kind !== "result") return state;
  const keys = new Set(state.reviewed);
  if (reviewed) keys.add(entry.key);
  else keys.delete(entry.key);
  return { ...state, reviewed: [...keys] };
}

export function remind(state: Preferences, entry: Entry, at: number | null): Preferences {
  if (entry.kind !== "result") return state;
  const reminders = state.reminders.filter((item) => item.key !== entry.key);
  if (at !== null)
    reminders.push({ key: entry.key, chatKey: entry.chat.key, messageId: entry.messageId, at });
  return { ...state, reminders };
}

export function attentionRows(entries: readonly Entry[], state: Preferences, now: number) {
  const reviewed = new Set(state.reviewed);
  const reminders = new Map(state.reminders.map((item) => [item.key, item.at]));
  const acknowledged = new Set(state.acknowledged);
  return entries
    .map((entry) => {
      const at = entry.kind === "result" ? reminders.get(entry.key) : undefined;
      const due = at !== undefined && at <= now;
      const later = at !== undefined && !due;
      // A reminder has its own one-shot appearance, not a second result.
      const changeKey = due ? key(entry.key, "due", String(at)) : entry.key;
      const isReviewed = entry.kind === "result" && reviewed.has(entry.key);
      return {
        entry,
        at,
        due,
        later,
        reviewed: isReviewed,
        changeKey,
        changed: !acknowledged.has(changeKey),
        pending: entry.kind === "result" && !isReviewed && !later,
      };
    })
    .sort(
      (a, b) =>
        Number(b.due) - Number(a.due) ||
        Date.parse(b.entry.time) - Date.parse(a.entry.time) ||
        a.entry.key.localeCompare(b.entry.key),
    );
}

export type Row = ReturnType<typeof attentionRows>[number];

export function matches(row: Row, filter: Filter): boolean {
  if (filter.project && filter.project !== row.entry.chat.projectKey) return false;
  if (filter.changed && !row.changed) return false;
  if (row.later) return filter.reason === "later";
  switch (filter.reason) {
    case "all":
      return true;
    case "reviewed":
      return row.reviewed;
    case "pending":
      return row.pending;
    case "due":
      return row.due;
    default:
      return row.entry.kind === filter.reason;
  }
}

export function acknowledge(state: Preferences, shown: readonly Row[]): Preferences {
  // Do not advance a global clock. Unavailable environments and filtered
  // entries must still surface on reconnect, even if their timestamps are old.
  const keys = new Set(state.acknowledged);
  for (const row of shown) {
    // Acknowledging a reminder also covers its underlying entry. Clearing
    // the due time must not make that same result appear new a second time.
    keys.add(row.entry.key);
    keys.add(row.changeKey);
  }
  return { ...state, acknowledged: [...keys].slice(-4096) };
}
