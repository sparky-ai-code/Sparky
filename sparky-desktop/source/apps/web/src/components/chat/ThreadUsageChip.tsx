import { memo, useMemo, useState } from "react";
import type { OrchestrationThreadActivity } from "@sparky/contracts";

import { formatContextWindowTokens } from "~/lib/contextWindow";
import { cn } from "~/lib/utils";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import {
  deriveThreadUsageSummary,
  formatThreadCostUsd,
  type ThreadUsageSummary,
} from "./threadUsage.logic";

function formatCount(value: number): string {
  return formatContextWindowTokens(value);
}

function usageLabel(summary: ThreadUsageSummary) {
  const price = summary.requests.some((request) => !request.reportedModel)
    ? "Unverified"
    : formatThreadCostUsd(summary.costUsd);
  return `${formatCount(summary.totalTokens)} tok · ${price}`;
}

export function ThreadUsageDetails({ summary }: { readonly summary: ThreadUsageSummary }) {
  const [visibleCount, setVisibleCount] = useState(10);
  return (
    <div className="flex max-h-[min(70vh,32rem)] flex-col gap-3 overflow-y-auto p-3 text-[11px] leading-4">
      <div className="flex items-center justify-between gap-3">
        <div className="font-medium text-xs">Thread usage</div>
        <div className="tabular-nums text-muted-foreground">{usageLabel(summary)}</div>
      </div>
      {summary.byModel.map((entry) => (
        <div key={entry.model}>
          <div className="flex items-center justify-between gap-3">
            <span className="break-all font-medium">{entry.model}</span>
            <span className="shrink-0 tabular-nums">{formatThreadCostUsd(entry.costUsd)}</span>
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 tabular-nums text-muted-foreground">
            <dt>
              {!entry.cacheReported || entry.freshInputTokens === undefined
                ? "Input (as reported)"
                : "Fresh input"}
            </dt>
            <dd className="text-right">
              {formatCount(
                entry.cacheReported
                  ? (entry.freshInputTokens ?? entry.inputTokens)
                  : entry.inputTokens,
              )}
            </dd>
            <dt>Cached input</dt>
            <dd className="text-right">
              {entry.cacheReported ? formatCount(entry.cachedInputTokens) : "Not reported"}
            </dd>
            <dt>Output</dt>
            <dd className="text-right">
              {formatCount(entry.outputTokens + entry.reasoningOutputTokens)}
            </dd>
          </dl>
        </div>
      ))}
      <div className="text-muted-foreground">
        List-price estimates at the time of each request, not a bill. Unverified means the provider
        did not confirm a model.
      </div>
      <details>
        <summary className="cursor-pointer font-medium">
          Usage history ({summary.requests.length})
        </summary>
        <ol className="divide-y">
          {summary.requests
            .slice(-visibleCount)
            .toReversed()
            .map((request, index) => (
              <li key={request.activityId} className="break-words py-2">
                <div className="flex justify-between gap-2 font-medium">
                  <span>
                    #{summary.requests.length - index} · {formatCount(request.totalTokens)} tok
                  </span>
                  <span>{formatThreadCostUsd(request.costUsd)}</span>
                </div>
                <div className="break-all">Provider: {request.reportedModel ?? "Unverified"}</div>
                <div className="break-all text-muted-foreground">
                  Requested: {request.requestedModel ?? "Unknown"}
                  {request.requestedEffort && ` · ${request.requestedEffort} effort`}
                </div>
                <div className="break-all text-muted-foreground">
                  Route: {request.routedModel ?? "Unknown"}
                </div>
                {request.schedule && (
                  <div className="text-muted-foreground">Prices: {request.schedule}</div>
                )}
              </li>
            ))}
        </ol>
        {summary.requests.length > visibleCount && (
          <button
            type="button"
            className="underline"
            onClick={() => setVisibleCount((count) => count + 10)}
          >
            Show older usage
          </button>
        )}
      </details>
    </div>
  );
}

export const ThreadUsageChip = memo(function ThreadUsageChip(props: {
  readonly activities: ReadonlyArray<OrchestrationThreadActivity> | undefined;
  readonly model: string | undefined;
}) {
  const summary = useMemo(
    () => deriveThreadUsageSummary({ activities: props.activities }),
    [props.activities],
  );

  if (summary === null) return null;

  const label = usageLabel(summary);

  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={150}
        closeDelay={150}
        render={
          <button
            type="button"
            data-testid="thread-usage-chip"
            aria-label={`Thread usage ${label}`}
            className={cn(
              "inline-flex h-6 shrink-0 cursor-default items-center rounded-md border border-transparent px-1.5 text-[11px] tabular-nums text-muted-foreground outline-none transition-colors",
              "hover:bg-accent data-[pressed]:bg-accent",
              "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
            )}
          >
            {label}
          </button>
        }
      />
      <PopoverPopup
        tooltipStyle
        side="bottom"
        align="end"
        className="w-80 max-w-[calc(100vw-1rem)] p-0"
      >
        <ThreadUsageDetails summary={summary} />
      </PopoverPopup>
    </Popover>
  );
});
