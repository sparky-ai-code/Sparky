import { useState } from "react";

import {
  claudeUsageTone,
  claudeWeeklyWarning,
  clampPercent,
  formatClaudeFullResetExpiry,
  formatClaudePercentUsed,
  formatClaudeResetTime,
  formatClaudeRunOutTime,
  type ClaudeUsageSnapshot,
  type ClaudeUsageTone,
  type ClaudeUsageWindow,
} from "../../account/claudeUsageLimits";
import { Button } from "../ui/button";

const BAR_CLASS: Record<ClaudeUsageTone, string> = {
  normal: "bg-blue-500",
  warning: "bg-amber-500",
  critical: "bg-red-500",
};

interface ClaudeUsageLimitsSectionProps {
  readonly snapshot: ClaudeUsageSnapshot | null;
  /** Current time, epoch ms. Passed in so projections stay consistent during a render. */
  readonly now: number;
  /** Omitted until the upgrade destination exists; the button stays disabled. */
  readonly onUpgradePlan?: () => void;
  /** Omitted until the credits purchase flow exists; the button stays disabled. */
  readonly onBuyUsageCredits?: () => void;
  /** Omitted while the reset action is blocked; the button stays disabled. */
  readonly onResetForFree?: () => Promise<void>;
}

function LimitRow({
  label,
  limit,
  now,
}: {
  readonly label: string;
  readonly limit: ClaudeUsageWindow;
  readonly now: number;
}) {
  const used = clampPercent(limit.usedPercent);
  const tone = claudeUsageTone(used);
  const percentLabel = formatClaudePercentUsed(used);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-medium text-foreground">{label}</span>
        <span className="text-xs tabular-nums text-muted-foreground">{percentLabel}</span>
      </div>
      <div
        role="progressbar"
        aria-label={`${label}: ${percentLabel}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(used)}
        className="h-2 overflow-hidden rounded-full bg-muted"
      >
        <div className={`h-full rounded-full ${BAR_CLASS[tone]}`} style={{ width: `${used}%` }} />
      </div>
      {limit.resetsAt > now ? (
        <span className="text-xs text-muted-foreground">
          Resets {formatClaudeResetTime(limit.resetsAt)}
        </span>
      ) : null}
    </div>
  );
}

function FullResetPanel({
  expiresAt,
  onResetForFree,
}: {
  readonly expiresAt: number;
  readonly onResetForFree?: () => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    if (!onResetForFree) return;
    setBusy(true);
    setError(null);
    try {
      await onResetForFree();
      setConfirming(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not reset your limits.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-col gap-0.5">
        <span className="text-sm font-medium text-foreground">Full reset</span>
        <span className="text-xs text-muted-foreground">
          Expires {formatClaudeFullResetExpiry(expiresAt)}
        </span>
      </div>
      {confirming ? (
        <div className="flex flex-col gap-2 sm:items-end">
          <span className="text-xs text-muted-foreground">
            Reset your usage limits now? This can't be undone.
          </span>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setConfirming(false);
                setError(null);
              }}
            >
              Cancel
            </Button>
            <Button size="sm" disabled={busy || !onResetForFree} onClick={() => void confirm()}>
              {busy ? "Resetting…" : "Confirm reset"}
            </Button>
          </div>
        </div>
      ) : (
        <Button
          size="sm"
          variant="outline"
          disabled={!onResetForFree}
          title={onResetForFree ? undefined : "Not available yet"}
          onClick={() => setConfirming(true)}
        >
          Reset for free
        </Button>
      )}
      {error ? (
        <p role="alert" className="text-xs text-destructive-foreground sm:basis-full">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function ClaudeUsageLimitsSection({
  snapshot,
  now,
  onUpgradePlan,
  onBuyUsageCredits,
  onResetForFree,
}: ClaudeUsageLimitsSectionProps) {
  if (!snapshot) {
    return (
      <section
        aria-label="Claude usage limits"
        className="flex flex-col gap-2 border-b pb-6"
      >
        <h2 className="text-sm font-medium text-foreground">Claude limits</h2>
        <p className="text-sm text-muted-foreground">
          Claude usage limits aren't available yet.
        </p>
      </section>
    );
  }

  const warning = claudeWeeklyWarning(snapshot, now);

  return (
    <section aria-label="Claude usage limits" className="flex flex-col gap-5 border-b pb-6">
      {warning ? (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="text-sm text-foreground">
            <span className="font-medium">Heads up.</span> At this pace you'll run out{" "}
            {formatClaudeRunOutTime(warning.exhaustsAt, now)}, before this week's reset.
          </p>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={!onUpgradePlan}
              title={onUpgradePlan ? undefined : "Not available yet"}
              onClick={onUpgradePlan}
            >
              Upgrade plan
            </Button>
            <Button
              size="sm"
              disabled={!onBuyUsageCredits}
              title={onBuyUsageCredits ? undefined : "Not available yet"}
              onClick={onBuyUsageCredits}
            >
              Buy usage credits
            </Button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-col gap-4">
        {snapshot.session ? (
          <LimitRow label="Current session" limit={snapshot.session} now={now} />
        ) : null}
        {snapshot.weekly ? (
          <LimitRow label="Weekly limit · All models" limit={snapshot.weekly} now={now} />
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <h2 className="text-sm font-medium text-foreground">Limit resets</h2>
        {snapshot.fullReset ? (
          <FullResetPanel
            expiresAt={snapshot.fullReset.expiresAt}
            {...(onResetForFree ? { onResetForFree } : {})}
          />
        ) : (
          <p className="text-sm text-muted-foreground">No reset is available right now.</p>
        )}
      </div>
    </section>
  );
}
