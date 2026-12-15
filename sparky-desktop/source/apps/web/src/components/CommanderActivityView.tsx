import type { ActivityRow } from "@sparky/shared/commanderActivityView";

import { formatRelativeTimeLabel } from "../timestampFormat";
import { cn } from "../lib/utils";

const INBOX_LABEL: Record<NonNullable<ActivityRow["inboxStatus"]>, string> = {
  queued: "Queued",
  handling: "Processing",
  done: "Done",
  failed: "Failed",
};

/** Status changes for a single inbox message are collapsed by buildActivityRows. */
export function CommanderActivityView({ rows }: { readonly rows: readonly ActivityRow[] }) {
  if (rows.length === 0) {
    return <p className="py-4 text-muted-foreground">No activity yet.</p>;
  }

  return (
    <ul aria-label="Commander activity" className="divide-y divide-border/60">
      {rows.map((row) => (
        <li key={row.id} className="flex items-start justify-between gap-3 py-2">
          <div className="min-w-0">
            <div className="break-words font-medium">{row.title}</div>
            <div className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-muted-foreground">
              <span>
                {row.kind === "trigger" ? "Trigger" : row.kind === "inbox" ? "Inbox" : "Action"}
              </span>
              {row.inboxStatus && (
                <span className={cn(row.inboxStatus === "failed" && "text-destructive")}>
                  {INBOX_LABEL[row.inboxStatus]}
                </span>
              )}
              {row.matched !== null && <span>{row.matched ? "Matched" : "Did not match"}</span>}
              {row.silentRetries > 0 && <span>Retries: {row.silentRetries}</span>}
              {row.escalated && <span>Escalated to chat</span>}
            </div>
            {row.note && (
              <p className="mt-1 break-words text-xs text-muted-foreground">{row.note}</p>
            )}
          </div>
          <time
            className="shrink-0 text-xs text-muted-foreground"
            dateTime={row.when}
            title={new Date(row.when).toLocaleString()}
          >
            {formatRelativeTimeLabel(row.when)}
          </time>
        </li>
      ))}
    </ul>
  );
}
