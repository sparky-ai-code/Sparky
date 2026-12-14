import { EnvironmentId, ThreadId } from "@sparky/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";
import { ApprovalList } from "./ApprovalList";
import type { ApprovalRow } from "./inbox";

const row: ApprovalRow = {
  target: {
    ref: { environmentId: EnvironmentId.make("env"), threadId: ThreadId.make("worker") },
    key: "not-for-display",
  },
  worker: "Component review",
  projectKey: "project",
  project: "Example",
  environment: "Office",
  branch: "preview",
  kind: "file-read",
  position: 2,
  createdAt: "2026-04-02T12:00:00Z",
};
function render(rows: ApprovalRow[], offline = false, unverified = 0) {
  return renderToStaticMarkup(
    <ApprovalList
      rows={rows}
      offline={offline}
      unverified={unverified}
      onOpen={() => {
        throw new Error("Unexpected navigation");
      }}
    />,
  );
}

describe("read-only approval list", () => {
  it("renders only a review link and descriptive context, never a group decision", () => {
    const html = render([row]);
    expect(html).toContain("Component review");
    expect(html).toContain("File read #2");
    expect(html).toContain("Office");
    expect(html).toContain("preview");
    expect(html).toContain("Review");
    expect(html).not.toMatch(/not-for-display|Approve once|Always allow|Decline|Approve all/);
  });
  it("does not declare an empty inbox while disconnected or awaiting details", () => {
    const offline = render([], true);
    const syncing = render([], false, 2);
    expect(offline).toContain("not connected");
    expect(syncing).toContain("2 workers");
    expect(offline + syncing).not.toContain("No visible workers");
    expect(render([])).toContain("No visible workers");
  });
});
