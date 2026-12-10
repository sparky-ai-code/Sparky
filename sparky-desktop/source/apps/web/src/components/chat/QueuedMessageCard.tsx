import { memo } from "react";

import { cn } from "~/lib/utils";
import type { QueuedTurnStatus } from "../../queuedTurnStore";
import { Button } from "../ui/button";

interface QueuedMessageCardProps {
  readonly prompt: string;
  readonly attachmentCount: number;
  readonly status: QueuedTurnStatus;
  readonly failureMessage: string | null;
  readonly onEdit: () => void;
  readonly onRemove: () => void;
  readonly onSendNow: () => void;
}

function describeQueuedMessage(prompt: string, attachmentCount: number): string {
  const firstLine = prompt.trim().split("\n")[0] ?? "";
  if (firstLine.length > 0) return firstLine;
  if (attachmentCount > 0) {
    return attachmentCount === 1 ? "1 attached image" : `${attachmentCount} attached images`;
  }
  return "Queued message";
}

/**
 * The message waiting above the composer. It is dimmed while queued, and
 * when the turn failed it says so and asks the user to Send or Remove it.
 */
export const QueuedMessageCard = memo(function QueuedMessageCard({
  prompt,
  attachmentCount,
  status,
  failureMessage,
  onEdit,
  onRemove,
  onSendNow,
}: QueuedMessageCardProps) {
  const isHeld = status === "held";
  const isDispatching = status === "dispatching";
  const label = isHeld
    ? (failureMessage ?? "Not sent: the turn failed.")
    : isDispatching
      ? "Sending..."
      : "Queued · sends when this turn ends";

  return (
    <div
      data-queued-turn-card="true"
      data-queued-turn-status={status}
      className={cn(
        "mx-3 mb-2 flex items-start gap-3 rounded-2xl border px-3 py-2 text-sm",
        isHeld
          ? "border-destructive/40 bg-destructive/5 text-foreground"
          : "border-border bg-muted/40 text-muted-foreground opacity-80",
      )}
    >
      <div className="min-w-0 flex-1">
        <p className={cn("text-xs", isHeld ? "text-destructive" : "text-muted-foreground/80")}>
          {label}
        </p>
        <p className="mt-0.5 truncate text-foreground/80">
          {describeQueuedMessage(prompt, attachmentCount)}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {isHeld ? (
          <Button size="sm" className="rounded-full" onClick={onSendNow}>
            Send
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="ghost"
          className="rounded-full"
          onClick={onEdit}
          disabled={isDispatching}
        >
          Edit
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="rounded-full"
          onClick={onRemove}
          disabled={isDispatching}
        >
          Remove
        </Button>
      </div>
    </div>
  );
});
