import { useMemo } from "react";
import { buildActivityRows, type ActivityRow } from "@sparky/shared/commanderActivityView";

import { usePrimaryEnvironmentId } from "../state/environments";
import { useEnvironmentQuery } from "../state/query";
import { serverEnvironment } from "../state/server";

const INBOX_LABEL: Record<NonNullable<ActivityRow["inboxStatus"]>, string> = {
  queued: "Queued",
  handling: "Handling",
  done: "Done",
  failed: "Failed",
};

function formatWhen(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
}

function describeMatch(row: ActivityRow): string | null {
  if (row.kind !== "trigger") return null;
  if (row.matched === true) return "Matched";
  if (row.matched === false) return "Did not match";
  return null;
}

/**
 * Activity log for one Commander. Shows trigger outcomes, inbox message status,
 * silent retry counts, and escalations. Background threads never appear in the
 * sidebar or chat; this view is the only place they show up.
 */
export function CommanderActivityView(props: { readonly threadId: string }) {
  const environmentId = usePrimaryEnvironmentId();
  const query = useEnvironmentQuery(
    environmentId === null
      ? null
      : serverEnvironment.commanderActivityList({
          environmentId,
          input: { threadId: props.threadId, limit: 100 },
        }),
  );

  const rows = useMemo(
    () => buildActivityRows(query.data?.entries ?? []),
    [query.data],
  );

  if (environmentId === null) {
    return <p className="text-sm text-muted-foreground">Connect to an environment to see activity.</p>;
  }
  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">No activity yet.</p>;
  }

  return (
    <ul className="flex flex-col gap-2" aria-label="Commander activity">
      {rows.map((row) => (
        <li key={row.id} className="rounded-md border border-border p-3 text-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">{row.title}</span>
            <time className="text-xs text-muted-foreground" dateTime={row.when}>
              {formatWhen(row.when)}
            </time>
          </div>
          <div className="mt-1 flex flex-wrap gap-2 text-xs text-muted-foreground">
            <span>{row.kind === "trigger" ? "Trigger" : row.kind === "inbox" ? "Inbox" : "Action"}</span>
            {row.inboxStatus ? <span>{INBOX_LABEL[row.inboxStatus]}</span> : null}
            {describeMatch(row) ? <span>{describeMatch(row)}</span> : null}
            {row.kind === "trigger" ? <span>Retries: {row.silentRetries}</span> : null}
            {row.escalated ? <span className="text-destructive">Escalated to chat</span> : null}
          </div>
          {row.note ? <p className="mt-1 text-xs text-muted-foreground">{row.note}</p> : null}
        </li>
      ))}
    </ul>
  );
}
