/**
 * View model for a Commander's activity log (spec sections 9 and 3a).
 *
 * Turns raw activity entries into rows a person can read. Inbox status changes
 * for one message collapse into a single row that shows the latest status. Rows
 * are sorted newest first. Pure, so the UI only renders what this returns.
 *
 * @module commander/commanderActivityView
 */
import type { CommanderActivityEntry } from "@sparky/contracts";

export type InboxRowStatus = "queued" | "handling" | "done" | "failed";

export interface ActivityRow {
  readonly id: string;
  /** "trigger" for a background thread outcome, "inbox" for a queued message, "action" otherwise. */
  readonly kind: "trigger" | "inbox" | "action";
  /** The trigger or request that started the work. */
  readonly title: string;
  /** When it finished, or when it was recorded if it has not finished. ISO-8601. */
  readonly when: string;
  /** Whether the output matched the request. Null when unknown. */
  readonly matched: boolean | null;
  readonly silentRetries: number;
  readonly escalated: boolean;
  /** Inbox status for inbox rows; null for everything else. */
  readonly inboxStatus: InboxRowStatus | null;
  readonly note: string | null;
}

export function buildActivityRows(entries: ReadonlyArray<CommanderActivityEntry>): ActivityRow[] {
  // Latest entry per inbox message wins, so status changes collapse into one row.
  const latestByMessage = new Map<string, CommanderActivityEntry>();
  const rows: CommanderActivityEntry[] = [];
  for (const entry of entries) {
    if (entry.inboxMessageId === undefined) {
      rows.push(entry);
      continue;
    }
    const previous = latestByMessage.get(entry.inboxMessageId);
    if (!previous || entry.recordedAt >= previous.recordedAt) {
      latestByMessage.set(entry.inboxMessageId, entry);
    }
  }
  const all = [...rows, ...latestByMessage.values()];

  return all
    .map((entry): ActivityRow => toRow(entry))
    .sort((a, b) => (a.when < b.when ? 1 : a.when > b.when ? -1 : 0));
}

function toRow(entry: CommanderActivityEntry): ActivityRow {
  const isInbox = entry.inboxMessageId !== undefined;
  const kind: ActivityRow["kind"] = isInbox
    ? "inbox"
    : entry.kind === "background-thread"
      ? "trigger"
      : "action";
  return {
    id: entry.id,
    kind,
    title: entry.request,
    when: entry.finishedAt ?? entry.recordedAt,
    matched: entry.matched ?? null,
    silentRetries: entry.silentRetries,
    escalated: entry.escalated,
    inboxStatus: entry.inboxStatus ?? null,
    note: entry.note ?? null,
  };
}
