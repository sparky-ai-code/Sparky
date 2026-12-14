import { type ApprovalRequestId, type ProviderApprovalDecision } from "@sparky/contracts";
import { memo } from "react";
import type { PendingApproval } from "../../session-logic";
import {
  decisionAvailable,
  suppressHeldDecision,
  type ApprovalReview,
} from "../approvals/decision";
import { Button } from "../ui/button";

interface ComposerPendingApprovalActionsProps {
  approval: PendingApproval;
  review: ApprovalReview;
  isResponding: boolean;
  onRespondToApproval: (
    requestId: ApprovalRequestId,
    decision: ProviderApprovalDecision,
  ) => Promise<unknown>;
}

export const ComposerPendingApprovalActions = memo(function ComposerPendingApprovalActions({
  approval,
  review,
  isResponding,
  onRespondToApproval,
}: ComposerPendingApprovalActionsProps) {
  if (review.replaced) {
    return (
      <Button
        size="sm"
        variant="outline"
        onKeyDown={suppressHeldDecision}
        onClick={review.reviewCurrent}
      >
        Review current request
      </Button>
    );
  }
  const controls = (decision: ProviderApprovalDecision) => ({
    disabled: isResponding || !decisionAvailable(review, approval, decision),
    onKeyDown: suppressHeldDecision,
    onClick: () => void onRespondToApproval(approval.requestId, decision),
  });
  return (
    <>
      <Button size="sm" variant="ghost" {...controls("cancel")}>
        Cancel turn
      </Button>
      <Button size="sm" variant="destructive-outline" {...controls("decline")}>
        Decline
      </Button>
      {!review.fromInbox && (
        <Button size="sm" variant="outline" {...controls("acceptForSession")}>
          Always allow this session
        </Button>
      )}
      <Button size="sm" variant="default" {...controls("accept")}>
        Approve once
      </Button>
    </>
  );
});
