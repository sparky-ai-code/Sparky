import type { ProviderApprovalDecision } from "@sparky/contracts";
import type { PendingApproval } from "../../session-logic";

export interface ApprovalReview {
  key: string;
  worker: string;
  project: string;
  environment: string;
  branch: string | null;
  checkout: string | null;
  position: number;
  fromInbox: boolean;
  verified: boolean;
  replaced: boolean;
  reviewCurrent: () => void;
}

export function decisionAvailable(
  review: Pick<ApprovalReview, "verified" | "replaced" | "fromInbox">,
  request: Pick<PendingApproval, "detail">,
  decision: ProviderApprovalDecision,
): boolean {
  if (!review.verified || review.replaced) return false;
  switch (decision) {
    case "decline":
    case "cancel":
      return true;
    case "acceptForSession":
      return !review.fromInbox && !!request.detail?.trim();
    case "accept":
      return !!request.detail?.trim();
    default:
      return false;
  }
}

export function suppressHeldDecision(event: {
  repeat: boolean;
  key: string;
  preventDefault: () => void;
  stopPropagation: () => void;
}) {
  if (event.repeat && (event.key === "Enter" || event.key === " ")) {
    event.preventDefault();
    event.stopPropagation();
  }
}
