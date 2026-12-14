import { Button } from "../ui/button";
import type { presentConnectionRecovery } from "./ConnectionRecovery.logic";
import { SettingsRow } from "./settingsLayout";

function observedAt(timestamp: number | null | undefined) {
  if (timestamp == null || !Number.isFinite(timestamp)) return null;
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return null;
  return (
    <time dateTime={date.toISOString()} className="tabular-nums">
      {date.toLocaleString(undefined, { dateStyle: "short", timeStyle: "medium" })}
    </time>
  );
}

export type ConnectionAction = "retry" | "pause" | "resume" | "forget";

export function ConnectionRecoveryRow({
  label,
  view,
  busy,
  error,
  onAction,
}: {
  readonly label: string;
  readonly view: ReturnType<typeof presentConnectionRecovery>;
  readonly busy: boolean;
  readonly error: string | null;
  readonly onAction: (action: ConnectionAction) => void;
}) {
  return (
    <SettingsRow
      title={
        <span className="truncate" title={label}>
          {label} · {view.route}
        </span>
      }
      description={view.summary}
      status={
        <div aria-live="polite">
          {view.failedAt != null && <div>Last failure: {observedAt(view.failedAt)}</div>}
          {view.retryAt != null && <div>Next retry: {observedAt(view.retryAt)}</div>}
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
        </div>
      }
      control={
        (view.saved || view.canRetry) && (
          <div className="flex flex-wrap items-center gap-1">
            {view.canRetry && (
              <Button
                disabled={busy}
                size="sm"
                aria-label={`Retry now: ${label}`}
                onClick={() => onAction("retry")}
              >
                Retry now
              </Button>
            )}
            {view.saved && (
              <>
                <Button
                  disabled={busy}
                  size="sm"
                  variant="outline"
                  aria-label={`${view.paused ? "Resume" : "Pause"} connection: ${label}`}
                  onClick={() => onAction(view.paused ? "resume" : "pause")}
                >
                  {view.paused ? "Resume connection" : "Pause connection"}
                </Button>
                <Button
                  disabled={busy}
                  size="sm"
                  variant="ghost"
                  aria-label={`Forget connection: ${label}`}
                  onClick={() => onAction("forget")}
                >
                  Forget…
                </Button>
              </>
            )}
          </div>
        )
      }
    >
      <details className="pb-3 text-xs text-muted-foreground">
        <summary className="cursor-pointer py-2 focus-visible:underline">
          Connection details
        </summary>
        <dl className="space-y-1.5">
          {view.details.map((row) => (
            <div key={row.label} className="flex flex-wrap justify-between gap-x-3">
              <dt>{row.label}</dt>
              <dd>
                {row.value}
                {row.at != null ? <> · {observedAt(row.at)}</> : null}
              </dd>
            </div>
          ))}
        </dl>
        {view.saved && (
          <p className="mt-3">
            Pausing keeps the pairing and stops updates here until you resume. It doesn’t send a
            task cancellation. Retry reconnects without resending your instructions.
          </p>
        )}
      </details>
    </SettingsRow>
  );
}
