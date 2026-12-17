import type {
  EventId,
  OrchestrationLatestTurn,
  OrchestrationSession,
  OrchestrationThreadActivity,
  TurnId,
} from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  advanceAttentionTracking,
  advanceTurnTracking,
  AGENT_ATTENTION_APPROVAL_FALLBACK,
  AGENT_ATTENTION_INPUT_FALLBACK,
  AGENT_NOTIFICATION_FALLBACK_BODY,
  AGENT_NOTIFICATION_MAX_CHARS,
  buildAgentAttentionBody,
  buildAgentFailureNotificationBody,
  buildAgentNotificationBody,
  markdownToPlainText,
  resolveAssistantMessageForTurn,
  type TurnTrackingState,
} from "./agentCompletionNotification";

const turn = (id: string) => id as TurnId;

function latestTurn(
  turnId: string,
  state: OrchestrationLatestTurn["state"],
  settled: boolean,
): OrchestrationLatestTurn {
  return {
    turnId: turn(turnId),
    state,
    requestedAt: "2026-01-01T00:00:00.000Z",
    startedAt: "2026-01-01T00:00:01.000Z",
    completedAt: settled ? "2026-01-01T00:00:05.000Z" : null,
    assistantMessageId: null,
  };
}

function session(
  status: OrchestrationSession["status"],
  activeTurnId: string | null,
  lastError: string | null = null,
): Pick<OrchestrationSession, "status" | "activeTurnId" | "lastError"> {
  return { status, activeTurnId: activeTurnId === null ? null : turn(activeTurnId), lastError };
}

describe("markdownToPlainText", () => {
  it("removes link syntax, keeping the label, even when the link wraps across lines", () => {
    const reply = [
      "Closed [PR #109](https://github.com/sparky-ai-code/",
      "Sparky/pull/109); GitHub confirms it is **CLOSED**.",
      "I did **not** merge #153 or #154: both have failing CI",
      "checks, including full-project typechecks.",
    ].join("\n");

    expect(markdownToPlainText(reply)).toBe(
      "Closed PR #109; GitHub confirms it is CLOSED. I did not merge #153 or #154: both have failing CI checks, including full-project typechecks.",
    );
  });

  it("joins hard-wrapped paragraph lines but keeps paragraph breaks", () => {
    expect(markdownToPlainText("First line\nstill the first paragraph.\n\nSecond paragraph.")).toBe(
      "First line still the first paragraph.\nSecond paragraph.",
    );
  });

  it("keeps list items on their own lines with bullets", () => {
    expect(
      markdownToPlainText("Done:\n- Fixed the badge\n- Added click routing\n1. Tests pass"),
    ).toBe("Done:\n• Fixed the badge\n• Added click routing\n1. Tests pass");
  });

  it("drops heading markers, emphasis markers, inline code ticks and rules", () => {
    expect(markdownToPlainText("## Summary\n\nRan `pnpm test` and it was *fine*.\n\n---")).toBe(
      "Summary\nRan pnpm test and it was fine.",
    );
  });

  it("keeps snake_case identifiers intact", () => {
    expect(markdownToPlainText("Set use_badge_count to true")).toBe("Set use_badge_count to true");
  });

  it("keeps code block content as plain lines and drops the fences", () => {
    expect(markdownToPlainText("Run:\n```sh\npnpm test\n```\nThen stop.")).toBe(
      "Run:\npnpm test\nThen stop.",
    );
  });
});

describe("buildAgentNotificationBody", () => {
  it("returns a fallback for an empty reply", () => {
    expect(buildAgentNotificationBody(" \n\t ")).toBe(AGENT_NOTIFICATION_FALLBACK_BODY);
  });

  it("caps long replies at a word boundary with an ellipsis", () => {
    const body = buildAgentNotificationBody(
      Array.from({ length: 80 }, (_, index) => `word${index}`).join(" "),
    );
    expect(body.endsWith("…")).toBe(true);
    expect(body.length).toBeLessThanOrEqual(AGENT_NOTIFICATION_MAX_CHARS);
    // Every kept word is whole, so the cut never lands mid-word.
    const keptWords = body.slice(0, -1).split(" ");
    expect(keptWords.every((word) => /^word\d+$/u.test(word))).toBe(true);
  });

  it("counts the ellipsis toward the cap for an unbroken run of text", () => {
    const body = buildAgentNotificationBody("x".repeat(AGENT_NOTIFICATION_MAX_CHARS + 1));
    expect(body.endsWith("…")).toBe(true);
    expect(body.length).toBe(AGENT_NOTIFICATION_MAX_CHARS);
  });

  it("keeps a reply exactly at the cap intact", () => {
    const text = "a".repeat(AGENT_NOTIFICATION_MAX_CHARS);
    expect(buildAgentNotificationBody(text)).toBe(text);
  });
});

describe("markdown edge cases", () => {
  it("keeps link destinations with balanced parentheses intact", () => {
    expect(markdownToPlainText("See [docs](https://example.com/Foo(bar)) for details.")).toBe(
      "See docs for details.",
    );
  });

  it("keeps inline code contents literal, including tag-shaped text", () => {
    expect(markdownToPlainText("Set `<TOKEN>` before retrying.")).toBe(
      "Set <TOKEN> before retrying.",
    );
    expect(markdownToPlainText("Returns `Promise<Result>` on success.")).toBe(
      "Returns Promise<Result> on success.",
    );
  });

  it("only closes a fence with the same marker and at least the same length", () => {
    expect(markdownToPlainText("Example:\n````md\n~~~\nstill code\n````\nDone.")).toBe(
      "Example:\n~~~\nstill code\nDone.",
    );
  });
});

describe("buildAgentFailureNotificationBody", () => {
  it("prefixes the provider error message", () => {
    expect(buildAgentFailureNotificationBody("Rate limit **exceeded**")).toBe(
      "Failed: Rate limit exceeded",
    );
  });

  it("uses a generic message when no error text was recorded", () => {
    expect(buildAgentFailureNotificationBody(null)).toBe("Failed: The run stopped with an error.");
  });
});

describe("resolveAssistantMessageForTurn", () => {
  it("selects the final assistant message for the given turn", () => {
    const earlier = { role: "assistant", turnId: turn("turn-1"), text: "Earlier" };
    const final = { role: "assistant", turnId: turn("turn-2"), text: "Final" };
    expect(resolveAssistantMessageForTurn([earlier, final], turn("turn-2"))).toBe(final);
  });

  it("does not use an assistant message from another turn", () => {
    expect(
      resolveAssistantMessageForTurn(
        [{ role: "assistant", turnId: turn("turn-1"), text: "Earlier" }],
        turn("turn-2"),
      ),
    ).toBeNull();
  });
});

describe("advanceTurnTracking", () => {
  it("only records state on the first observation, so reopening the app replays nothing", () => {
    const { outcome, state } = advanceTurnTracking(null, {
      latestTurn: latestTurn("turn-1", "completed", true),
      session: session("ready", null),
    });
    expect(outcome).toBeNull();
    expect(state.turnId).toBe(turn("turn-1"));
  });

  it("announces a turn that moves from running to completed", () => {
    const running = advanceTurnTracking(null, {
      latestTurn: latestTurn("turn-1", "running", false),
      session: session("running", "turn-1"),
    }).state;
    const done = advanceTurnTracking(running, {
      latestTurn: latestTurn("turn-1", "completed", true),
      session: session("ready", null),
    });
    expect(done.outcome).toEqual({ kind: "completed", turnId: turn("turn-1") });
  });

  it("announces a failed turn with the session's error text", () => {
    const running = advanceTurnTracking(null, {
      latestTurn: latestTurn("turn-1", "running", false),
      session: session("running", "turn-1"),
    }).state;
    const failed = advanceTurnTracking(running, {
      latestTurn: latestTurn("turn-1", "error", true),
      session: session("error", null, "Provider crashed"),
    });
    expect(failed.outcome).toEqual({
      kind: "failed",
      turnId: turn("turn-1"),
      lastError: "Provider crashed",
    });
  });

  it("does not announce a turn the user interrupted", () => {
    const running = advanceTurnTracking(null, {
      latestTurn: latestTurn("turn-1", "running", false),
      session: session("running", "turn-1"),
    }).state;
    const interrupted = advanceTurnTracking(running, {
      latestTurn: latestTurn("turn-1", "interrupted", true),
      session: session("interrupted", null),
    });
    expect(interrupted.outcome).toBeNull();
  });

  it("announces a new turn that settled between two observations", () => {
    const previous: TurnTrackingState = {
      turnId: turn("turn-1"),
      settled: true,
      announcedTurnId: turn("turn-1"),
    };
    const next = advanceTurnTracking(previous, {
      latestTurn: latestTurn("turn-2", "completed", true),
      session: session("ready", null),
    });
    expect(next.outcome).toEqual({ kind: "completed", turnId: turn("turn-2") });
  });

  it("announces each turn at most once when the state flickers", () => {
    const running = advanceTurnTracking(null, {
      latestTurn: latestTurn("turn-1", "running", false),
      session: session("running", "turn-1"),
    }).state;
    const first = advanceTurnTracking(running, {
      latestTurn: latestTurn("turn-1", "completed", true),
      session: session("ready", null),
    });
    const flicker = advanceTurnTracking(
      advanceTurnTracking(first.state, {
        latestTurn: latestTurn("turn-1", "running", false),
        session: session("running", "turn-1"),
      }).state,
      {
        latestTurn: latestTurn("turn-1", "completed", true),
        session: session("ready", null),
      },
    );
    expect(first.outcome).not.toBeNull();
    expect(flicker.outcome).toBeNull();
  });
});

describe("advanceAttentionTracking", () => {
  const waiting = (approval: boolean, input: boolean) => ({
    hasPendingApprovals: approval,
    hasPendingUserInput: input,
  });

  it("only records state on the first observation, so reopening the app replays nothing", () => {
    const { attention, state } = advanceAttentionTracking(null, waiting(true, false));
    expect(attention).toBeNull();
    expect(state).toEqual({ approval: true, input: false });
  });

  it("reports an approval when its flag rises, and not again while it stays set", () => {
    const idle = advanceAttentionTracking(null, waiting(false, false)).state;
    const blocked = advanceAttentionTracking(idle, waiting(true, false));
    expect(blocked.attention).toBe("approval");
    const still = advanceAttentionTracking(blocked.state, waiting(true, false));
    expect(still.attention).toBeNull();
  });

  it("reports a question when the input flag rises", () => {
    const idle = advanceAttentionTracking(null, waiting(false, false)).state;
    const asked = advanceAttentionTracking(idle, waiting(false, true));
    expect(asked.attention).toBe("input");
  });

  it("reports again after the flag clears and rises a second time", () => {
    const first = advanceAttentionTracking(
      advanceAttentionTracking(null, waiting(false, false)).state,
      waiting(true, false),
    );
    const cleared = advanceAttentionTracking(first.state, waiting(false, false));
    expect(cleared.attention).toBeNull();
    const second = advanceAttentionTracking(cleared.state, waiting(true, false));
    expect(second.attention).toBe("approval");
  });

  it("prefers approval when both flags rise in one step", () => {
    const idle = advanceAttentionTracking(null, waiting(false, false)).state;
    const both = advanceAttentionTracking(idle, waiting(true, true));
    expect(both.attention).toBe("approval");
  });
});

describe("buildAgentAttentionBody", () => {
  const activity = (
    id: string,
    kind: string,
    payload: unknown,
    createdAt = "2026-01-01T00:00:02.000Z",
  ): OrchestrationThreadActivity => ({
    id: id as EventId,
    tone: kind === "user-input.requested" ? "info" : "approval",
    kind,
    summary: kind,
    payload,
    turnId: turn("turn-1"),
    createdAt,
  });

  it("names the pending command when the approval is loaded", () => {
    const body = buildAgentAttentionBody("approval", [
      activity("e1", "approval.requested", {
        requestId: "r1",
        requestKind: "command",
        detail: "pnpm test",
      }),
    ]);
    expect(body).toBe("Needs your approval to run pnpm test");
  });

  it("keeps command text literal, including underscores and asterisks", () => {
    const body = buildAgentAttentionBody("approval", [
      activity("e1", "approval.requested", {
        requestId: "r1",
        requestKind: "command",
        detail: "cat __init__.py *.md",
      }),
    ]);
    expect(body).toBe("Needs your approval to run cat __init__.py *.md");
  });

  it("uses the generic approval line when no activity is loaded", () => {
    expect(buildAgentAttentionBody("approval", [])).toBe(AGENT_ATTENTION_APPROVAL_FALLBACK);
  });

  it("drops an approval that was already resolved", () => {
    const body = buildAgentAttentionBody("approval", [
      activity("e1", "approval.requested", {
        requestId: "r1",
        requestKind: "command",
        detail: "rm -rf x",
      }),
      activity("e2", "approval.resolved", { requestId: "r1" }, "2026-01-01T00:00:03.000Z"),
    ]);
    expect(body).toBe(AGENT_ATTENTION_APPROVAL_FALLBACK);
  });

  it("quotes the first question of the pending input request", () => {
    const body = buildAgentAttentionBody("input", [
      activity("e1", "user-input.requested", {
        requestId: "r2",
        questions: [
          {
            id: "q1",
            header: "Scope",
            question: "Should the migration keep the old column?",
            options: [{ label: "Yes", description: "Keep it" }],
          },
        ],
      }),
    ]);
    expect(body).toBe("Has a question for you: Should the migration keep the old column?");
  });

  it("uses the generic input line when the question is not loaded", () => {
    expect(buildAgentAttentionBody("input", [])).toBe(AGENT_ATTENTION_INPUT_FALLBACK);
  });

  it("caps a long command at the notification limit", () => {
    const longCommand = `echo ${"word ".repeat(200)}`;
    const body = buildAgentAttentionBody("approval", [
      activity("e1", "approval.requested", {
        requestId: "r1",
        requestKind: "command",
        detail: longCommand,
      }),
    ]);
    expect(body.length).toBeLessThanOrEqual(AGENT_NOTIFICATION_MAX_CHARS);
    expect(body.endsWith("…")).toBe(true);
  });
});

describe("bounded native notification Markdown", () => {
  it("detects additional text at the exact limit after ignored Markdown", () => {
    const body = "A " + "x".repeat(278);
    expect(buildAgentNotificationBody(body + "\n---")).toBe(body);
    expect(buildAgentNotificationBody(body + "\n\n---\n\nLater")).toBe(body.slice(0, 279) + "…");
  });

  it("keeps wrapped links in list continuations before clipping across paragraphs", () => {
    const introduction = "- See [the reference\nmanual](https://example.com/docs) for the changes.";
    const remainder = "Additional details continue in the transcript. ".repeat(35);
    const body = buildAgentNotificationBody(introduction + "\n\n" + remainder);
    expect(body).toMatch(/^• See the reference manual for the changes[.]\n/);
    expect(body.endsWith("…")).toBe(true);
    expect(body.length).toBeLessThanOrEqual(280);
  });
});
