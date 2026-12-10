import { memo, useMemo } from "react";
import type { OrchestrationThreadActivity } from "@sparky/contracts";

import { formatContextWindowTokens } from "~/lib/contextWindow";
import { cn } from "~/lib/utils";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { deriveThreadUsageSummary, formatThreadCostUsd } from "./threadUsage.logic";

function formatCount(value: number): string {
  return formatContextWindowTokens(value);
}

export const ThreadUsageChip = memo(function ThreadUsageChip(props: {
  readonly activities: ReadonlyArray<OrchestrationThreadActivity> | undefined;
  readonly model: string | undefined;
}) {
  const summary = useMemo(
    () => deriveThreadUsageSummary({ activities: props.activities, model: props.model }),
    [props.activities, props.model],
  );

  // Hide when pricing or the token breakdown is unknown, rather than show a guessed cost.
  if (summary === null) return null;

  const label = `${formatCount(summary.totalTokens)} tok · ${formatThreadCostUsd(summary.costUsd)}`;

  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={150}
        closeDelay={0}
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
      <PopoverPopup tooltipStyle side="bottom" align="end" className="w-80 max-w-none p-0">
        <div className="flex flex-col gap-2 p-3">
          <div className="flex items-center justify-between gap-3">
            <div className="font-medium text-muted-foreground text-xs">Thread usage</div>
            <div className="text-[11px] tabular-nums text-muted-foreground/70">
              {formatCount(summary.totalTokens)} tok · {formatThreadCostUsd(summary.costUsd)}
            </div>
          </div>
          <div className="flex flex-col gap-2">
            {summary.byModel.map((entry) => (
              <div key={entry.model} className="flex flex-col gap-1 text-[11px] leading-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="truncate font-medium text-foreground/90">{entry.model}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground/80">
                    {formatThreadCostUsd(entry.costUsd)}
                  </span>
                </div>
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 tabular-nums text-muted-foreground/70">
                  <dt>Input</dt>
                  <dd className="text-right">{formatCount(entry.inputTokens)}</dd>
                  <dt>Cached</dt>
                  <dd className="text-right">{formatCount(entry.cachedInputTokens)}</dd>
                  <dt>Output</dt>
                  <dd className="text-right">
                    {formatCount(entry.outputTokens + entry.reasoningOutputTokens)}
                  </dd>
                </dl>
              </div>
            ))}
          </div>
          <div className="text-[11px] leading-4 text-muted-foreground/60">
            Estimated at list API prices. Not a billing record.
          </div>
        </div>
      </PopoverPopup>
    </Popover>
  );
});
