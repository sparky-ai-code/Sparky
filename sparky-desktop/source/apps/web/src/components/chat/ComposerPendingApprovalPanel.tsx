import { memo } from "react";
import type { ApprovalReview } from "../approvals/decision";
import { type PendingApproval } from "../../session-logic";

interface ComposerPendingApprovalPanelProps {
  approval: PendingApproval;
  pendingCount: number;
  review?: ApprovalReview;
}

export const ComposerPendingApprovalPanel = memo(function ComposerPendingApprovalPanel({
  approval,
  pendingCount,
  review,
}: ComposerPendingApprovalPanelProps) {
  const approvalSummary =
    approval.requestKind === "command"
      ? "Command approval requested"
      : approval.requestKind === "file-read"
        ? "File-read approval requested"
        : approval.requestKind === "file-change"
          ? "File-change approval requested"
          : "Tool approval requested";
  const detailLabel =
    approval.requestKind === "command"
      ? "Command"
      : approval.requestKind === "file-read"
        ? "File to read"
        : approval.requestKind === "file-change"
          ? "File change"
          : "Tool";

  return (
    <div className="px-4 py-3.5 sm:px-5 sm:py-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="uppercase text-sm tracking-[0.2em]">PENDING APPROVAL</span>
        <span className="text-sm font-medium">{approvalSummary}</span>
        {pendingCount > 1 ? (
          <span className="text-xs text-muted-foreground">
            {review?.position ?? 1}/{pendingCount}
          </span>
        ) : null}
      </div>
      {review && (
        <div className="mt-2 space-y-1 break-words text-xs text-muted-foreground">
          <p>
            <bdi>{review.worker}</bdi> · <bdi>{review.project}</bdi> ·{" "}
            <bdi>{review.environment}</bdi>
          </p>
          <p>
            Assigned branch: <bdi>{review.branch ?? "Unavailable"}</bdi>
          </p>
          {review.checkout && (
            <p>
              Checkout: <bdi className="font-mono">{review.checkout}</bdi>
            </p>
          )}
          {review.replaced ? (
            <p role="status">
              The selected request changed or closed. Review this request separately.
            </p>
          ) : !review.verified ? (
            <p role="status">Waiting for live confirmation. Decisions are disabled.</p>
          ) : !approval.detail?.trim() ? (
            <p role="status">Missing action details. Ask for a new request before approving.</p>
          ) : review.fromInbox ? (
            <p>Approval applies to this request only.</p>
          ) : null}
        </div>
      )}
      {approval.detail ? (
        <div className="mt-3 rounded-lg border border-border/65 bg-background/70 p-3">
          <p className="text-xs font-medium text-muted-foreground">{detailLabel}</p>
          <pre
            aria-label={detailLabel}
            className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-foreground"
            data-approval-detail="complete"
          >
            {approval.detail}
          </pre>
        </div>
      ) : null}
    </div>
  );
});
