import { ApprovalRequestId } from "@sparky/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";
import { type PendingApproval } from "../../session-logic";
import { ComposerPendingApprovalActions } from "../chat/ComposerPendingApprovalActions";
import { ComposerPendingApprovalPanel } from "../chat/ComposerPendingApprovalPanel";
import {
  approvalEditorKey,
  decisionAvailable,
  suppressHeldDecision,
  type ApprovalReview,
} from "./decision";

const request: PendingApproval = {
  requestId: ApprovalRequestId.make("request"),
  requestKind: "file-change",
  createdAt: "2026-04-01T13:00:00Z",
  detail: "Change README.md",
};
const review: ApprovalReview = {
  key: "example",
  worker: "Docs",
  environment: "Office",
  project: "Example",
  branch: "docs/update",
  checkout: "/sample/docs",
  position: 2,
  verified: true,
  replaced: false,
  fromInbox: true,
  reviewCurrent: vi.fn(),
};

function actions(context: ApprovalReview, approval = request, responding = false) {
  return renderToStaticMarkup(
    <ComposerPendingApprovalActions
      approval={approval}
      review={context}
      isResponding={responding}
      onRespondToApproval={vi.fn()}
    />,
  );
}

describe("approval review", () => {
  it("shows the originating worker, assigned checkout and actual queue position", () => {
    const html = renderToStaticMarkup(
      <ComposerPendingApprovalPanel approval={request} review={review} pendingCount={5} />,
    );
    for (const expected of [
      "Docs",
      "Office",
      "Example",
      "docs/update",
      "/sample/docs",
      "2/5",
      "Change README.md",
      "this request only",
    ]) {
      expect(html).toContain(expected);
    }
  });
  it("never lets an inbox selection grant a session permission", () => {
    const html = actions(review);
    expect(html).toContain("Approve once");
    expect(html).toContain("Decline");
    expect(html).not.toContain("Always allow");
    expect(decisionAvailable(review, request, "acceptForSession")).toBe(false);
    expect(decisionAvailable(review, request, "accept")).toBe(true);
  });
  it("blocks both grants without details while retaining refusal and cancellation", () => {
    const incomplete = { ...request, detail: "   " };
    const direct = { ...review, fromInbox: false };
    expect(decisionAvailable(direct, incomplete, "accept")).toBe(false);
    expect(decisionAvailable(direct, incomplete, "acceptForSession")).toBe(false);
    expect(decisionAvailable(direct, incomplete, "decline")).toBe(true);
    expect(decisionAvailable(direct, incomplete, "cancel")).toBe(true);
    expect(actions(direct, incomplete).match(/ disabled=""/g)).toHaveLength(2);
  });
  it("replaces every decision button with a fresh review when selection expires", () => {
    const replaced = { ...review, replaced: true };
    const html = actions(replaced);
    expect(html).toContain("Review current request");
    expect(html).not.toMatch(/Approve|Decline|Cancel turn/);
    expect(decisionAvailable(replaced, request, "accept")).toBe(false);
    expect(decisionAvailable(replaced, request, "decline")).toBe(false);
  });
  it("disables all controls while offline or awaiting an earlier response", () => {
    for (const html of [actions({ ...review, verified: false }), actions(review, request, true)]) {
      expect(html.match(/ disabled=""/g)).toHaveLength(3);
      expect(html.match(/ type="button"/g)).toHaveLength(3);
    }
  });
  it("suppresses held activation keys but leaves deliberate keyboard decisions intact", () => {
    const preventDefault = vi.fn();
    const stopPropagation = vi.fn();
    for (const key of ["Enter", " ", "Tab"]) {
      suppressHeldDecision({ key, repeat: true, preventDefault, stopPropagation });
      suppressHeldDecision({ key, repeat: false, preventDefault, stopPropagation });
    }
    expect(preventDefault).toHaveBeenCalledTimes(2);
    expect(stopPropagation).toHaveBeenCalledTimes(2);
  });
});

describe("draft keyboard ownership", () => {
  it("consumes Enter through a queue of prompts and a held key after the last one", () => {
    const keys = [true, true, true, false].map((pending, index) =>
      approvalEditorKey(pending, "Enter", { repeat: index > 0, shiftKey: false }),
    );
    expect(keys).toEqual(["block", "block", "block", "block"]);
    expect(approvalEditorKey(false, "Enter", { repeat: false, shiftKey: false })).toBe("normal");
  });
  it("leaves draft edits and newline insertion with the editor instead of invoking a shortcut", () => {
    for (const key of ["KeyDown", "ArrowUp", "ArrowDown", "Tab", "Enter"] as const) {
      expect(approvalEditorKey(true, key, { repeat: false, shiftKey: key === "Enter" })).toBe(
        "edit",
      );
    }
    expect(approvalEditorKey(false, "KeyDown", { repeat: false, shiftKey: false })).toBe("normal");
  });
});
