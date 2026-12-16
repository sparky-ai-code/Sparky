import { EnvironmentId, MessageId, ProjectId, ThreadId } from "@sparky/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";
import { CatchUpList } from "./CatchUpList";
import {
  attentionRows,
  emptyPreferences,
  remind,
  signals,
  visibleChats,
  type Entry,
} from "./catchUp";

const environmentId = EnvironmentId.make("env");
const project = { environmentId, title: "Rover", id: ProjectId.make("p") };
const time = "2026-12-08T17:26:00Z";
const shell = {
  environmentId,
  id: ThreadId.make("thread"),
  projectId: project.id,
  title: "Review notes",
  archivedAt: null,
  updatedAt: time,
  session: null,
  latestTurn: null,
  interactionMode: "plan" as const,
  hasActionableProposedPlan: false,
  hasPendingUserInput: true,
  hasPendingApprovals: true,
};
const chats = visibleChats(
  [project],
  [shell, { ...shell, title: "Hidden debug chat", hidden: true }],
  new Map([[environmentId, "Laptop"]]),
);
const result: Entry = {
  chat: chats[0]!,
  kind: "result",
  time,
  messageId: MessageId.make("opaque"),
  key: "target",
};
const state = remind({ ...emptyPreferences, followed: [result.chat.key] }, result, 200);

function render(now: number) {
  return renderToStaticMarkup(
    <CatchUpList
      chats={chats}
      rows={attentionRows([...signals(chats[0]!), result], state, now)}
      unavailable={["Studio"]}
      pendingDetails={0}
      preferences={state}
      update={() => {}}
      onOpen={() => {}}
    />,
  );
}

describe("Catch up panel", () => {
  it("separates unavailable projects and active questions from deferred results without approval controls", () => {
    const html = render(100);
    expect(html).toContain("Studio");
    expect(html).toContain("Rover");
    expect(html).toContain("Laptop");
    expect(html).toContain("Review notes");
    expect(html).toContain("Since my last check");
    expect(html).toContain("Acknowledge shown");
    expect(html).not.toMatch(/Mark reviewed|Next unreviewed|Hidden debug chat|Approve|Deny|opaque/);
  });

  it("renders a due reminder with separate navigation, review and dismissal controls", () => {
    const html = render(200);
    expect(html).toContain("Next unreviewed");
    expect(html).toContain("Mark reviewed");
    expect(html).toContain("Reschedule");
    expect(html).toContain("Dismiss");
    expect(html.match(/Reminder due/g)).toHaveLength(1);
    expect(html).not.toMatch(/Hidden debug chat|Approve|Deny|opaque/);
  });
});
