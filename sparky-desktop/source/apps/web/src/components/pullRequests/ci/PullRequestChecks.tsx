import type { GitHubCiSnapshot } from "@sparky/contracts";
import { CheckDiagnostics } from "./CheckDiagnostics.tsx";
import { ciCoverage, ciFailure, ciIssue, ciJobUrl, ciPending, ciSummary } from "./checkSummary.ts";

type Props = {
  snapshot: GitHubCiSnapshot | null;
  stale: boolean;
  refreshing: boolean;
  onRefresh: (inspect: boolean) => void;
  openExternal: (url: string) => void;
};

export function PullRequestChecks({ snapshot, stale, refreshing, onRefresh, openExternal }: Props) {
  const label = refreshing ? "Refreshing checks…" : ciSummary(snapshot, stale);
  const actionable = snapshot?.checks.filter((row) => ciFailure(row) || ciPending(row)) ?? [];
  return (
    <details className="min-w-0 text-sm">
      <summary className="cursor-pointer break-words" aria-live="polite">
        {label}
      </summary>
      <div className="mt-2 space-y-2 text-xs leading-5">
        <button
          type="button"
          className="underline underline-offset-2 disabled:opacity-60"
          onClick={() => onRefresh(false)}
          disabled={refreshing}
        >
          Refresh checks
        </button>
        {snapshot && !snapshot.headIssue ? (
          <button
            type="button"
            className="ml-3 underline underline-offset-2 disabled:opacity-60"
            disabled={refreshing}
            onClick={() => onRefresh(true)}
          >
            Inspect required checks and log access
          </button>
        ) : null}
        {snapshot ? (
          <>
            <p className="break-words text-muted-foreground">
              {stale || refreshing ? "Last scan" : "Scanned"} {snapshot.repository}#
              {snapshot.number} ·{" "}
              <code title={snapshot.headSha}>{snapshot.headSha.slice(0, 8)}</code> ·{" "}
              <time dateTime={new Date(snapshot.checkedAt).toISOString()}>
                {new Date(snapshot.checkedAt).toLocaleString()}
              </time>
            </p>
            <ul>
              <li>PR revision: {ciIssue(snapshot.headIssue)}</li>
              <li>Check runs: {ciCoverage(snapshot.runs)}</li>
              <li>Commit statuses: {ciCoverage(snapshot.statuses)}</li>
              {snapshot.suiteIssue ? (
                <li>Check suite coverage: {ciIssue(snapshot.suiteIssue)}</li>
              ) : null}
            </ul>
            {!stale && !refreshing && snapshot.diagnostics ? (
              <CheckDiagnostics
                diagnostics={snapshot.diagnostics}
                repository={snapshot.repository}
                openExternal={openExternal}
              />
            ) : null}
            {!stale && !snapshot.headIssue && actionable.length > 0 ? (
              <ul className="max-h-48 space-y-1 overflow-y-auto">
                {actionable.map((row) => (
                  <li key={`${row.kind}:${row.id}`} className="break-words">
                    <span className={ciFailure(row) ? "text-destructive" : "text-muted-foreground"}>
                      {row.state.replaceAll("_", " ")} ·{" "}
                    </span>
                    <button
                      type="button"
                      className="break-all text-left underline underline-offset-2"
                      onClick={() => openExternal(ciJobUrl(snapshot, row))}
                    >
                      <bdi>{row.name}</bdi> · {row.kind} #{row.id}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="text-muted-foreground">
              Only reported checks are counted. GitHub determines merge eligibility.
            </p>
          </>
        ) : null}
      </div>
    </details>
  );
}
