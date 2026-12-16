import { MessageId } from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";
import { type ChatMessage } from "../../types";
import { type MessagesTimelineRow } from "./MessagesTimeline.logic";
import {
  createTimelineMinimapItemDeriver,
  deriveTimelineMinimapItems,
} from "./timelineMinimapItems";

function row(id: string, role: ChatMessage["role"], text: string): MessagesTimelineRow {
  const time = "2026-12-16T00:00:00.000Z";
  return {
    kind: "message",
    id,
    createdAt: time,
    message: {
      id: MessageId.make(id),
      role,
      text,
      turnId: null,
      createdAt: time,
      updatedAt: time,
      streaming: false,
    },
    durationStart: time,
    showAssistantMeta: role === "assistant",
    showAssistantCopyButton: true,
    assistantCopyStreaming: false,
  };
}

describe("timeline minimap item cache", () => {
  it("keeps old turn previews while streaming a replacement last reply", () => {
    const unownedRow = row("unowned", "assistant", "Ignored before first user");
    const user = row("u", "user", " Hello\n\nWorld  ");
    const earlierAssistant = row("a1", "assistant", "Only the last reply counts");
    const latestAssistant = row("a2", "assistant", "Original  reply");
    const secondUser = row("u2", "user", "\n \t");
    const derivation = createTimelineMinimapItemDeriver();
    const originalRows = [unownedRow, user, earlierAssistant, latestAssistant, secondUser];
    expect(derivation(originalRows)).toEqual([
      { id: "u", rowIndex: 1, userText: "Hello World", assistantText: "Original reply" },
      { id: "u2", rowIndex: 4, userText: null, assistantText: null },
    ]);
    const nextRows = [...originalRows, row("a3", "assistant", "New streamed\ttext")];
    expect(derivation(nextRows)).toEqual(deriveTimelineMinimapItems(nextRows));
    expect(derivation(nextRows)[1]?.assistantText).toBe("New streamed text");
    const revealedOlderRow = row("older", "user", "Page in older turns");
    expect(derivation([revealedOlderRow, ...nextRows])[1]?.rowIndex).toBe(2);
  });

  it("refreshes cached text if an existing message object changes", () => {
    const user = row("u", "user", "Before");
    const derivation = createTimelineMinimapItemDeriver();
    expect(derivation([user])[0]?.userText).toBe("Before");
    if (user.kind !== "message") throw new Error("Invalid fixture");
    Object.assign(user.message, { text: "After\nedit" });
    expect(derivation([user])[0]?.userText).toBe("After edit");
  });
});
