import { describe, expect, it } from "vite-plus/test";
import {
  claudeCodeToolHeading,
  resolveWorkEntryToolKey,
  computeStableMessagesTimelineRows,
  computeMessageDurationStart,
  deriveHiddenTurnStarts,
  deriveMessagesTimelineRows,
  normalizeCompactToolLabel,
  parseAgentThreadAttribution,
  resolveAssistantMessageCopyState,
  resolveStreamingMarkdownFlushDelay,
  CONTINUED_WORKING_DIVIDER_TONE_CLASS,
} from "./MessagesTimeline.logic";

describe("continued-working divider", () => {
  const message = (
    id: string,
    role: "user" | "assistant",
    turnId: string | null,
    streaming = false,
  ) => ({
    id,
    kind: "message" as const,
    createdAt: "2026-01-01T00:00:00Z",
    message: {
      id: id as never,
      role,
      text: `${role} ${id}`,
      turnId: turnId as never,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
      streaming,
    },
  });
  const agentStatus = (id: string) => ({
    id,
    kind: "work" as const,
    createdAt: "2026-01-01T00:00:05Z",
    entry: {
      id: `${id}-activity`,
      createdAt: "2026-01-01T00:00:05Z",
      label: "Agent 1a2b3c4d finished.",
      tone: "info" as const,
      sourceActivityKind: "commander.agent.status",
    },
  });
  const derive = (
    timelineEntries: Parameters<typeof deriveMessagesTimelineRows>[0]["timelineEntries"],
    extra: Partial<Parameters<typeof deriveMessagesTimelineRows>[0]> = {},
  ) =>
    deriveMessagesTimelineRows({
      timelineEntries,
      isWorking: false,
      activeTurnStartedAt: null,
      turnDiffSummaryByAssistantMessageId: new Map(),
      revertTurnCountByUserMessageId: new Map(),
      ...extra,
    });

  it("divides a settled turn from a turn an agent notification restarted", () => {
    const rows = derive(
      [
        message("user-1", "user", null),
        message("assistant-1", "assistant", "turn-1"),
        agentStatus("status-1"),
        message("assistant-2", "assistant", "turn-2", true),
      ],
      { commanderName: "Atlas" },
    );

    const dividerIndex = rows.findIndex((row) => row.kind === "continued-working");
    const statusIndex = rows.findIndex((row) => row.id === "agent-status:status-1");
    const lastReplyIndex = rows.findIndex(
      (row) => row.kind === "message" && row.message.id === "assistant-1",
    );
    const nextReplyIndex = rows.findIndex(
      (row) => row.kind === "message" && row.message.id === "assistant-2",
    );
    // Between the settled reply and the restarted turn, never inside either.
    expect(lastReplyIndex).toBeLessThan(dividerIndex);
    expect(dividerIndex).toBeLessThan(statusIndex);
    expect(statusIndex).toBeLessThan(nextReplyIndex);
    expect(rows[dividerIndex]).toEqual({
      kind: "continued-working",
      id: "continued-working:status-1",
      createdAt: "2026-01-01T00:00:05Z",
      commanderName: "Atlas",
    });
  });

  it("never shows the divider outside a Commander thread", () => {
    const rows = derive([
      message("user-1", "user", null),
      message("assistant-1", "assistant", "turn-1"),
      agentStatus("status-1"),
      message("assistant-2", "assistant", "turn-2"),
    ]);
    expect(rows.some((row) => row.kind === "continued-working")).toBe(false);
  });

  it("does not split a turn that is still running when the notification lands", () => {
    const rows = derive(
      [
        message("user-1", "user", null),
        message("assistant-1", "assistant", "turn-1", true),
        agentStatus("status-1"),
        message("assistant-2", "assistant", "turn-1", true),
      ],
      { commanderName: "Atlas", runningTurnId: "turn-1" as never },
    );
    expect(rows.some((row) => row.kind === "continued-working")).toBe(false);
  });

  it("still divides when the resumed turn is hidden from the visible timeline", () => {
    // Hidden Commander turns are filtered out before derivation, so their start
    // times are passed in separately.
    const rows = derive(
      [
        message("user-1", "user", null),
        message("assistant-1", "assistant", "turn-1"),
        agentStatus("status-1"),
      ],
      {
        commanderName: "Atlas",
        hiddenTurnStarts: [{ key: "wake-2", turnId: null, startedAt: "2026-01-01T00:00:06Z" }],
      },
    );
    expect(rows.some((row) => row.kind === "continued-working")).toBe(true);
  });

  it("ignores a hidden turn that was already running before the notification", () => {
    const rows = derive(
      [
        message("user-1", "user", null),
        message("assistant-1", "assistant", "turn-1"),
        agentStatus("status-1"),
      ],
      {
        commanderName: "Atlas",
        hiddenTurnStarts: [{ key: "wake-2", turnId: null, startedAt: "2026-01-01T00:00:01Z" }],
      },
    );
    expect(rows.some((row) => row.kind === "continued-working")).toBe(false);
  });

  it("keeps the divider for a hidden continuation after a later user message", () => {
    const rows = derive(
      [
        message("user-1", "user", null),
        message("assistant-1", "assistant", "turn-1"),
        agentStatus("status-1"),
        { ...message("user-2", "user", null), createdAt: "2026-01-01T00:00:20Z" },
      ],
      {
        commanderName: "Atlas",
        hiddenTurnStarts: [{ key: "wake-2", turnId: null, startedAt: "2026-01-01T00:00:08Z" }],
      },
    );
    expect(rows.some((row) => row.kind === "continued-working")).toBe(true);
  });

  it("never divides a status that arrived inside a turn that kept going", () => {
    // The status lands between two replies of turn-1. A later hidden turn must not
    // place the divider inside turn-1.
    const rows = derive(
      [
        message("user-1", "user", null),
        message("assistant-0", "assistant", "turn-1"),
        agentStatus("status-1"),
        message("assistant-1", "assistant", "turn-1"),
      ],
      {
        commanderName: "Atlas",
        hiddenTurnStarts: [{ key: "wake-2", turnId: null, startedAt: "2026-01-01T00:00:06Z" }],
      },
    );
    expect(rows.some((row) => row.kind === "continued-working")).toBe(false);
  });

  it("never divides a status that arrived while its reply was still streaming", () => {
    // The reply was created before the status and completed after it, so the
    // status landed inside a running turn even though the reply now reads as settled.
    const reply = message("assistant-0", "assistant", "turn-1");
    const rows = derive(
      [
        message("user-1", "user", null),
        { ...reply, message: { ...reply.message, updatedAt: "2026-01-01T00:00:10Z" } },
        agentStatus("status-1"),
      ],
      {
        commanderName: "Atlas",
        hiddenTurnStarts: [{ key: "wake-2", turnId: null, startedAt: "2026-01-01T00:00:20Z" }],
      },
    );
    expect(rows.some((row) => row.kind === "continued-working")).toBe(false);
  });

  it("does not divide a notification after which no new turn starts", () => {
    const rows = derive(
      [
        message("user-1", "user", null),
        message("assistant-1", "assistant", "turn-1"),
        agentStatus("status-1"),
      ],
      { commanderName: "Atlas" },
    );
    expect(rows.some((row) => row.kind === "continued-working")).toBe(false);
  });

  // Agent outcomes reach the Commander through its hidden inbox, so the server writes
  // no status entry. A wake turn is then the only sign that the Commander resumed.
  it("divides a settled reply from a hidden wake turn with no visible status", () => {
    const rows = derive(
      [message("user-1", "user", null), message("assistant-1", "assistant", "turn-1")],
      {
        commanderName: "Atlas",
        hiddenTurnStarts: [{ key: "wake-2", turnId: null, startedAt: "2026-01-01T00:00:06Z" }],
      },
    );
    const dividerIndex = rows.findIndex((row) => row.kind === "continued-working");
    const lastReplyIndex = rows.findIndex(
      (row) => row.kind === "message" && row.message.id === "assistant-1",
    );
    expect(dividerIndex).toBeGreaterThan(lastReplyIndex);
    expect(rows[dividerIndex]).toEqual({
      kind: "continued-working",
      id: "continued-working:hidden:wake-2",
      createdAt: "2026-01-01T00:00:06Z",
      commanderName: "Atlas",
    });
  });

  it("places a wake divider before a visible message that comes after the wake", () => {
    const rows = derive(
      [
        message("user-1", "user", null),
        message("assistant-1", "assistant", "turn-1"),
        { ...message("user-2", "user", null), createdAt: "2026-01-01T00:00:20Z" },
      ],
      {
        commanderName: "Atlas",
        hiddenTurnStarts: [{ key: "wake-2", turnId: null, startedAt: "2026-01-01T00:00:08Z" }],
      },
    );
    const dividerIndex = rows.findIndex((row) => row.kind === "continued-working");
    const userIndex = rows.findIndex(
      (row) => row.kind === "message" && row.message.id === "user-2",
    );
    expect(dividerIndex).toBeGreaterThan(-1);
    expect(dividerIndex).toBeLessThan(userIndex);
  });

  it("shows one divider for a run of wake turns with no visible message between them", () => {
    const rows = derive(
      [message("user-1", "user", null), message("assistant-1", "assistant", "turn-1")],
      {
        commanderName: "Atlas",
        hiddenTurnStarts: [
          { key: "wake-2", turnId: null, startedAt: "2026-01-01T00:00:06Z" },
          { key: "wake-3", turnId: null, startedAt: "2026-01-01T00:00:09Z" },
        ],
      },
    );
    expect(rows.filter((row) => row.kind === "continued-working")).toHaveLength(1);
  });

  it("places wakes before ties, deduplicates them stably and keeps the working indicator last", () => {
    const rows = derive(
      [
        message("a", "assistant", "turn-a"),
        { ...message("invalid", "user", null), createdAt: "invalid" },
        { ...message("b", "assistant", "turn-b"), createdAt: "2026-01-01T00:00:20Z" },
        { ...message("c", "assistant", "turn-c"), createdAt: "2026-01-01T00:00:30Z" },
      ],
      {
        commanderName: "Atlas",
        isWorking: true,
        hiddenTurnStarts: [
          { key: "late", turnId: null, startedAt: "2026-01-01T00:00:31Z" },
          { key: "first", turnId: null, startedAt: "2026-01-01T00:00:06Z" },
          { key: "bad", turnId: null, startedAt: "invalid" },
          { key: "same", turnId: null, startedAt: "2026-01-01T00:00:06Z" },
          { key: "early", turnId: null, startedAt: "2025-12-31T23:59:59Z" },
          { key: "tied", turnId: null, startedAt: "2026-01-01T00:00:20Z" },
        ],
      },
    );
    expect(rows.map((row) => row.id)).toEqual([
      "a",
      "invalid",
      "continued-working:hidden:first",
      "continued-working:hidden:tied",
      "b",
      "c",
      "continued-working:hidden:late",
      "working-indicator-row",
    ]);
  });

  it("uses the last eligible message in timeline order even if clocks go backwards", () => {
    const rows = derive(
      [
        { ...message("a", "assistant", "turn-a"), createdAt: "2026-01-01T00:00:20Z" },
        { ...message("u", "user", null), createdAt: "2026-01-01T00:00:05Z" },
        message("b", "assistant", "turn-b"),
      ],
      {
        commanderName: "Atlas",
        hiddenTurnStarts: [
          { key: "first", turnId: null, startedAt: "2026-01-01T00:00:06Z" },
          { key: "second", turnId: null, startedAt: "2026-01-01T00:00:25Z" },
        ],
      },
    );
    expect(rows.map((row) => row.id)).toEqual(["continued-working:hidden:first", "a", "u", "b"]);
  });

  it("uses the latest valid status to suppress only wakes already explained by a status", () => {
    const rows = derive(
      [
        { ...message("a", "assistant", "turn-a"), createdAt: "2026-01-01T00:00:03Z" },
        agentStatus("status"),
        { ...agentStatus("invalid"), createdAt: "invalid" },
        { ...agentStatus("older"), createdAt: "2026-01-01T00:00:01Z" },
        { ...message("b", "assistant", "turn-b"), createdAt: "2026-01-01T00:00:10Z" },
      ],
      {
        commanderName: "Atlas",
        hiddenTurnStarts: [
          { key: "suppressed", turnId: null, startedAt: "2026-01-01T00:00:04Z" },
          { key: "after", turnId: null, startedAt: "2026-01-01T00:00:12Z" },
        ],
      },
    );
    expect(rows.filter((row) => row.kind === "continued-working").map((row) => row.id)).toEqual([
      "continued-working:status",
      "continued-working:hidden:after",
    ]);
  });

  it("shows no wake divider when the last reply is still running", () => {
    const rows = derive(
      [message("user-1", "user", null), message("assistant-1", "assistant", "turn-1", true)],
      {
        commanderName: "Atlas",
        hiddenTurnStarts: [{ key: "wake-2", turnId: null, startedAt: "2026-01-01T00:00:06Z" }],
      },
    );
    expect(rows.some((row) => row.kind === "continued-working")).toBe(false);
  });

  it("shows no wake divider when a visible user message came after the last reply", () => {
    // The user's message starts its own turn, so the wake does not resume a settled reply.
    const rows = derive(
      [message("assistant-1", "assistant", "turn-1"), message("user-1", "user", null)],
      {
        commanderName: "Atlas",
        hiddenTurnStarts: [{ key: "wake-2", turnId: null, startedAt: "2026-01-01T00:00:06Z" }],
      },
    );
    expect(rows.some((row) => row.kind === "continued-working")).toBe(false);
  });

  it("never shows a wake divider outside a Commander thread", () => {
    const rows = derive(
      [message("user-1", "user", null), message("assistant-1", "assistant", "turn-1")],
      {
        hiddenTurnStarts: [{ key: "wake-2", turnId: null, startedAt: "2026-01-01T00:00:06Z" }],
      },
    );
    expect(rows.some((row) => row.kind === "continued-working")).toBe(false);
  });

  it("uses pure black in light mode and a theme token in dark mode", () => {
    expect(CONTINUED_WORKING_DIVIDER_TONE_CLASS).toBe("text-black dark:text-foreground");
  });

  describe("real wake-up runs", () => {
    // The client holds every loaded message, hidden ones included. ChatView derives the
    // wake starts from that full list, then renders only the visible messages.
    type Msg = {
      id: string;
      role: "user" | "assistant";
      turnId: string | null;
      text: string;
      createdAt: string;
      updatedAt: string;
      streaming: boolean;
      hidden?: boolean;
    };
    const msg = (overrides: Partial<Msg> & Pick<Msg, "id" | "role">): Msg => ({
      turnId: null,
      text: overrides.id,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
      streaming: false,
      ...overrides,
    });
    const renderRun = (allMessages: ReadonlyArray<Msg>) => {
      const hiddenTurnStarts = deriveHiddenTurnStarts(allMessages);
      const visible = allMessages.filter((m) => m.hidden !== true);
      const rows = deriveMessagesTimelineRows({
        timelineEntries: visible.map((m) => ({
          id: m.id,
          kind: "message" as const,
          createdAt: m.createdAt,
          message: m as never,
        })),
        isWorking: false,
        activeTurnStartedAt: null,
        turnDiffSummaryByAssistantMessageId: new Map(),
        revertTurnCountByUserMessageId: new Map(),
        commanderName: "Atlas",
        hiddenTurnStarts,
      });
      return rows;
    };
    const dividers = (rows: ReadonlyArray<{ kind: string }>) =>
      rows.filter((row) => row.kind === "continued-working");

    it("shows one divider after the last visible reply for a run of wakes", () => {
      // Visible reply, then three wakes in a row: the first writes a reply, the second
      // runs tools only and writes none, the third writes a reply. No visible message between.
      const rows = renderRun([
        msg({ id: "user-1", role: "user", createdAt: "2026-01-01T00:00:00Z" }),
        msg({
          id: "assistant-1",
          role: "assistant",
          turnId: "turn-1",
          createdAt: "2026-01-01T00:00:10Z",
          updatedAt: "2026-01-01T00:00:10Z",
        }),
        msg({ id: "wake-1", role: "user", hidden: true, createdAt: "2026-01-01T00:01:00Z" }),
        msg({
          id: "hidden-1",
          role: "assistant",
          turnId: "turn-2",
          hidden: true,
          createdAt: "2026-01-01T00:01:05Z",
          updatedAt: "2026-01-01T00:01:30Z",
        }),
        msg({ id: "wake-2", role: "user", hidden: true, createdAt: "2026-01-01T00:02:00Z" }),
        msg({ id: "wake-3", role: "user", hidden: true, createdAt: "2026-01-01T00:03:00Z" }),
        msg({
          id: "hidden-3",
          role: "assistant",
          turnId: "turn-4",
          hidden: true,
          createdAt: "2026-01-01T00:03:05Z",
          updatedAt: "2026-01-01T00:03:40Z",
        }),
      ]);

      expect(dividers(rows)).toEqual([
        {
          kind: "continued-working",
          id: "continued-working:hidden:wake-1",
          createdAt: "2026-01-01T00:01:00Z",
          commanderName: "Atlas",
        },
      ]);
      const replyIndex = rows.findIndex((row) => row.id === "assistant-1");
      const dividerIndex = rows.findIndex((row) => row.kind === "continued-working");
      expect(dividerIndex).toBeGreaterThan(replyIndex);
      // The hidden prompts and replies never reach the visible rows.
      const hiddenRowIds = rows.filter((row) => /^(wake|hidden)-/.test(row.id));
      expect(hiddenRowIds).toEqual([]);
    });

    it("shows the divider for a single wake that runs tools and writes no reply", () => {
      const rows = renderRun([
        msg({ id: "user-1", role: "user", createdAt: "2026-01-01T00:00:00Z" }),
        msg({
          id: "assistant-1",
          role: "assistant",
          turnId: "turn-1",
          createdAt: "2026-01-01T00:00:10Z",
          updatedAt: "2026-01-01T00:00:10Z",
        }),
        msg({ id: "wake-1", role: "user", hidden: true, createdAt: "2026-01-01T00:01:00Z" }),
      ]);
      expect(dividers(rows)).toHaveLength(1);
    });

    it("places the run's divider before a visible message sent after the wakes", () => {
      const rows = renderRun([
        msg({ id: "user-1", role: "user", createdAt: "2026-01-01T00:00:00Z" }),
        msg({
          id: "assistant-1",
          role: "assistant",
          turnId: "turn-1",
          createdAt: "2026-01-01T00:00:10Z",
          updatedAt: "2026-01-01T00:00:10Z",
        }),
        msg({ id: "wake-1", role: "user", hidden: true, createdAt: "2026-01-01T00:01:00Z" }),
        msg({ id: "user-2", role: "user", createdAt: "2026-01-01T00:05:00Z" }),
      ]);
      const dividerIndex = rows.findIndex((row) => row.kind === "continued-working");
      const userIndex = rows.findIndex((row) => row.id === "user-2");
      expect(dividerIndex).toBeGreaterThan(-1);
      expect(dividerIndex).toBeLessThan(userIndex);
    });

    it("derives a start from each hidden prompt only, never from visible messages", () => {
      expect(
        deriveHiddenTurnStarts([
          msg({ id: "user-1", role: "user", createdAt: "2026-01-01T00:00:00Z" }),
          msg({ id: "wake-1", role: "user", hidden: true, createdAt: "2026-01-01T00:01:00Z" }),
          msg({
            id: "hidden-1",
            role: "assistant",
            turnId: "turn-2",
            hidden: true,
            createdAt: "2026-01-01T00:01:05Z",
          }),
        ]),
      ).toEqual([{ key: "wake-1", turnId: null, startedAt: "2026-01-01T00:01:00Z" }]);
    });
  });
});

describe("parseAgentThreadAttribution", () => {
  it("extracts the sender address and hides the relay instructions from displayed text", () => {
    expect(
      parseAgentThreadAttribution(
        '[Message from Sparky agent in thread parent-thread (environment local-env)]\nReply to this agent with sparky_thread_message(threadId="parent-thread", environmentId="local-env"). A reply in this conversation alone is not delivered to the sender.\n\nReview tests.',
      ),
    ).toEqual({ threadId: "parent-thread", environmentId: "local-env", message: "Review tests." });
  });

  it("leaves ordinary user messages unchanged", () => {
    expect(parseAgentThreadAttribution("A normal message.")).toBeNull();
  });
});

describe("resolveStreamingMarkdownFlushDelay", () => {
  it("paces markdown renders while allowing an overdue frame immediately", () => {
    expect(resolveStreamingMarkdownFlushDelay(100, 112)).toBe(36);
    expect(resolveStreamingMarkdownFlushDelay(100, 148)).toBe(0);
    expect(resolveStreamingMarkdownFlushDelay(100, 200)).toBe(0);
  });

  it("falls back to one frame for invalid clocks", () => {
    expect(resolveStreamingMarkdownFlushDelay(Number.NaN, 100)).toBe(48);
  });
});

describe("computeMessageDurationStart", () => {
  it("returns message createdAt when there is no preceding user message", () => {
    const result = computeMessageDurationStart([
      {
        id: "a1",
        role: "assistant",
        createdAt: "2026-01-01T00:00:05Z",
        updatedAt: "2026-01-01T00:00:10Z",
        streaming: false,
      },
    ]);
    expect(result).toEqual(new Map([["a1", "2026-01-01T00:00:05Z"]]));
  });

  it("uses the user message createdAt for the first assistant response", () => {
    const result = computeMessageDurationStart([
      {
        id: "u1",
        role: "user",
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
        streaming: false,
      },
      {
        id: "a1",
        role: "assistant",
        createdAt: "2026-01-01T00:00:30Z",
        updatedAt: "2026-01-01T00:00:30Z",
        streaming: false,
      },
    ]);

    expect(result).toEqual(
      new Map([
        ["u1", "2026-01-01T00:00:00Z"],
        ["a1", "2026-01-01T00:00:00Z"],
      ]),
    );
  });

  it("uses the previous completed assistant updatedAt for subsequent assistant responses", () => {
    const result = computeMessageDurationStart([
      {
        id: "u1",
        role: "user",
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
        streaming: false,
      },
      {
        id: "a1",
        role: "assistant",
        createdAt: "2026-01-01T00:00:30Z",
        updatedAt: "2026-01-01T00:00:30Z",
        streaming: false,
      },
      {
        id: "a2",
        role: "assistant",
        createdAt: "2026-01-01T00:00:55Z",
        updatedAt: "2026-01-01T00:00:55Z",
        streaming: false,
      },
    ]);

    expect(result).toEqual(
      new Map([
        ["u1", "2026-01-01T00:00:00Z"],
        ["a1", "2026-01-01T00:00:00Z"],
        ["a2", "2026-01-01T00:00:30Z"],
      ]),
    );
  });

  it("does not advance the boundary for a streaming message", () => {
    const result = computeMessageDurationStart([
      {
        id: "u1",
        role: "user",
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
        streaming: false,
      },
      {
        id: "a1",
        role: "assistant",
        createdAt: "2026-01-01T00:00:30Z",
        updatedAt: "2026-01-01T00:00:40Z",
        streaming: true,
      },
      {
        id: "a2",
        role: "assistant",
        createdAt: "2026-01-01T00:00:55Z",
        updatedAt: "2026-01-01T00:00:55Z",
        streaming: false,
      },
    ]);

    expect(result).toEqual(
      new Map([
        ["u1", "2026-01-01T00:00:00Z"],
        ["a1", "2026-01-01T00:00:00Z"],
        ["a2", "2026-01-01T00:00:00Z"],
      ]),
    );
  });

  it("resets the boundary on a new user message", () => {
    const result = computeMessageDurationStart([
      {
        id: "u1",
        role: "user",
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
        streaming: false,
      },
      {
        id: "a1",
        role: "assistant",
        createdAt: "2026-01-01T00:00:30Z",
        updatedAt: "2026-01-01T00:00:30Z",
        streaming: false,
      },
      {
        id: "u2",
        role: "user",
        createdAt: "2026-01-01T00:01:00Z",
        updatedAt: "2026-01-01T00:01:00Z",
        streaming: false,
      },
      {
        id: "a2",
        role: "assistant",
        createdAt: "2026-01-01T00:01:20Z",
        updatedAt: "2026-01-01T00:01:20Z",
        streaming: false,
      },
    ]);

    expect(result).toEqual(
      new Map([
        ["u1", "2026-01-01T00:00:00Z"],
        ["a1", "2026-01-01T00:00:00Z"],
        ["u2", "2026-01-01T00:01:00Z"],
        ["a2", "2026-01-01T00:01:00Z"],
      ]),
    );
  });

  it("handles system messages without affecting the boundary", () => {
    const result = computeMessageDurationStart([
      {
        id: "u1",
        role: "user",
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
        streaming: false,
      },
      {
        id: "s1",
        role: "system",
        createdAt: "2026-01-01T00:00:01Z",
        updatedAt: "2026-01-01T00:00:01Z",
        streaming: false,
      },
      {
        id: "a1",
        role: "assistant",
        createdAt: "2026-01-01T00:00:30Z",
        updatedAt: "2026-01-01T00:00:30Z",
        streaming: false,
      },
    ]);

    expect(result).toEqual(
      new Map([
        ["u1", "2026-01-01T00:00:00Z"],
        ["s1", "2026-01-01T00:00:00Z"],
        ["a1", "2026-01-01T00:00:00Z"],
      ]),
    );
  });

  it("returns empty map for empty input", () => {
    expect(computeMessageDurationStart([])).toEqual(new Map());
  });
});

describe("normalizeCompactToolLabel", () => {
  it("removes trailing completion wording from command labels", () => {
    expect(normalizeCompactToolLabel("Ran command complete")).toBe("Ran command");
  });

  it("removes trailing completion wording from other labels", () => {
    expect(normalizeCompactToolLabel("Read file completed")).toBe("Read file");
  });
});

describe("resolveAssistantMessageCopyState", () => {
  it("returns enabled copy state for completed assistant messages", () => {
    expect(
      resolveAssistantMessageCopyState({
        showCopyButton: true,
        text: "Ship it",
        streaming: false,
      }),
    ).toEqual({
      text: "Ship it",
      visible: true,
    });
  });

  it("hides copy while an assistant message is still streaming", () => {
    expect(
      resolveAssistantMessageCopyState({
        showCopyButton: true,
        text: "Still streaming",
        streaming: true,
      }),
    ).toEqual({
      text: "Still streaming",
      visible: false,
    });
  });

  it("hides copy for empty completed assistant messages", () => {
    expect(
      resolveAssistantMessageCopyState({
        showCopyButton: true,
        text: "   ",
        streaming: false,
      }),
    ).toEqual({
      text: null,
      visible: false,
    });
  });

  it("hides copy for non-terminal assistant messages", () => {
    expect(
      resolveAssistantMessageCopyState({
        showCopyButton: false,
        text: "Interim thought",
        streaming: false,
      }),
    ).toEqual({
      text: "Interim thought",
      visible: false,
    });
  });
});

describe("deriveMessagesTimelineRows", () => {
  it("gives a background agent status its own row, outside any tool group", () => {
    const rows = deriveMessagesTimelineRows({
      timelineEntries: [
        {
          id: "tool-1-entry",
          kind: "work",
          createdAt: "2026-01-01T00:00:00Z",
          entry: {
            id: "tool-1",
            createdAt: "2026-01-01T00:00:00Z",
            label: "Ran a command",
            tone: "tool",
            command: "ls",
          },
        },
        {
          id: "agent-status-entry",
          kind: "work",
          createdAt: "2026-01-01T00:00:01Z",
          entry: {
            id: "agent-status-1",
            createdAt: "2026-01-01T00:00:01Z",
            label: "Agent 1a2b3c4d is blocked: It is waiting for your approval.",
            detail: "Approve the change to continue.",
            tone: "info",
            sourceActivityKind: "commander.agent.status",
          },
        },
        {
          id: "tool-2-entry",
          kind: "work",
          createdAt: "2026-01-01T00:00:02Z",
          entry: {
            id: "tool-2",
            createdAt: "2026-01-01T00:00:02Z",
            label: "Read a file",
            tone: "tool",
            requestKind: "file-read",
          },
        },
      ],
      isWorking: false,
      activeTurnStartedAt: null,
      turnDiffSummaryByAssistantMessageId: new Map(),
      revertTurnCountByUserMessageId: new Map(),
    });

    const statusRows = rows.filter((row) => row.kind === "agent-status");
    expect(statusRows).toEqual([
      {
        kind: "agent-status",
        id: "agent-status:agent-status-entry",
        createdAt: "2026-01-01T00:00:01Z",
        label: "Agent 1a2b3c4d is blocked: It is waiting for your approval.",
        detail: "Approve the change to continue.",
        tone: "info",
      },
    ]);
    const groupedIds = rows.flatMap((row) =>
      row.kind === "work-activity" ? row.groupedEntries.map((entry) => entry.id) : [],
    );
    expect(groupedIds).not.toContain("agent-status-1");
  });

  it("only enables assistant copy for the terminal assistant message in a turn", () => {
    const rows = deriveMessagesTimelineRows({
      timelineEntries: [
        {
          id: "user-1-entry",
          kind: "message",
          createdAt: "2026-01-01T00:00:00Z",
          message: {
            id: "user-1" as never,
            role: "user",
            text: "Write a poem",
            turnId: null,
            createdAt: "2026-01-01T00:00:00Z",
            updatedAt: "2026-01-01T00:00:00Z",
            streaming: false,
          },
        },
        {
          id: "assistant-thought-entry",
          kind: "message",
          createdAt: "2026-01-01T00:00:10Z",
          message: {
            id: "assistant-thought" as never,
            role: "assistant",
            text: "I should ground this first.",
            turnId: "turn-1" as never,
            createdAt: "2026-01-01T00:00:10Z",
            updatedAt: "2026-01-01T00:00:11Z",
            streaming: false,
          },
        },
        {
          id: "assistant-final-entry",
          kind: "message",
          createdAt: "2026-01-01T00:00:20Z",
          message: {
            id: "assistant-final" as never,
            role: "assistant",
            text: "Here is the poem.",
            turnId: "turn-1" as never,
            createdAt: "2026-01-01T00:00:20Z",
            updatedAt: "2026-01-01T00:00:30Z",
            streaming: false,
          },
        },
      ],
      expandedTurnIds: new Set(["turn-1" as never]),
      isWorking: false,
      activeTurnStartedAt: null,
      turnDiffSummaryByAssistantMessageId: new Map(),
      revertTurnCountByUserMessageId: new Map(),
    });

    const assistantRows = rows.filter(
      (row): row is Extract<(typeof rows)[number], { kind: "message" }> =>
        row.kind === "message" && row.message.role === "assistant",
    );

    expect(assistantRows).toHaveLength(2);
    expect(assistantRows[0]?.showAssistantCopyButton).toBe(false);
    expect(assistantRows[1]?.showAssistantCopyButton).toBe(true);
  });

  it("marks only the active assistant turn as streaming for copy controls", () => {
    const rows = deriveMessagesTimelineRows({
      timelineEntries: [
        {
          id: "assistant-one-entry",
          kind: "message",
          createdAt: "2026-01-01T00:00:10Z",
          message: {
            id: "assistant-one" as never,
            role: "assistant",
            text: "Earlier response.",
            turnId: "turn-1" as never,
            createdAt: "2026-01-01T00:00:10Z",
            updatedAt: "2026-01-01T00:00:11Z",
            streaming: false,
          },
        },
        {
          id: "assistant-two-entry",
          kind: "message",
          createdAt: "2026-01-01T00:00:20Z",
          message: {
            id: "assistant-two" as never,
            role: "assistant",
            text: "Active response.",
            turnId: "turn-2" as never,
            createdAt: "2026-01-01T00:00:20Z",
            updatedAt: "2026-01-01T00:00:30Z",
            streaming: false,
          },
        },
      ],
      latestTurn: {
        turnId: "turn-2" as never,
        state: "running",
        startedAt: "2026-01-01T00:00:19Z",
        completedAt: null,
      },
      isWorking: false,
      activeTurnStartedAt: null,
      turnDiffSummaryByAssistantMessageId: new Map(),
      revertTurnCountByUserMessageId: new Map(),
    });

    const assistantRows = rows.filter(
      (row): row is Extract<(typeof rows)[number], { kind: "message" }> =>
        row.kind === "message" && row.message.role === "assistant",
    );

    expect(assistantRows[0]?.assistantCopyStreaming).toBe(false);
    expect(assistantRows[1]?.assistantCopyStreaming).toBe(true);
  });

  it("projects assistant diff summaries and user revert counts onto the affected rows", () => {
    const assistantTurnDiffSummary = {
      turnId: "turn-1" as never,
      completedAt: "2026-01-01T00:00:30Z",
      assistantMessageId: "assistant-1" as never,
      checkpointTurnCount: 2,
      checkpointRef: "checkpoint-1" as never,
      status: "ready" as const,
      files: [{ path: "src/index.ts", kind: "modified", additions: 3, deletions: 1 }],
    };

    const rows = deriveMessagesTimelineRows({
      timelineEntries: [
        {
          id: "user-entry",
          kind: "message",
          createdAt: "2026-01-01T00:00:00Z",
          message: {
            id: "user-1" as never,
            role: "user",
            text: "Do the thing",
            turnId: null,
            createdAt: "2026-01-01T00:00:00Z",
            updatedAt: "2026-01-01T00:00:00Z",
            streaming: false,
          },
        },
        {
          id: "assistant-entry",
          kind: "message",
          createdAt: "2026-01-01T00:00:20Z",
          message: {
            id: "assistant-1" as never,
            role: "assistant",
            text: "Done",
            turnId: "turn-1" as never,
            createdAt: "2026-01-01T00:00:20Z",
            updatedAt: "2026-01-01T00:00:30Z",
            streaming: false,
          },
        },
      ],
      isWorking: false,
      activeTurnStartedAt: null,
      turnDiffSummaryByAssistantMessageId: new Map([
        ["assistant-1" as never, assistantTurnDiffSummary],
      ]),
      revertTurnCountByUserMessageId: new Map([["user-1" as never, 1]]),
    });

    const userRow = rows.find(
      (row): row is Extract<(typeof rows)[number], { kind: "message" }> =>
        row.kind === "message" && row.message.role === "user",
    );
    const assistantRow = rows.find(
      (row): row is Extract<(typeof rows)[number], { kind: "message" }> =>
        row.kind === "message" && row.message.role === "assistant",
    );

    expect(userRow?.revertTurnCount).toBe(1);
    expect(assistantRow?.assistantTurnDiffSummary).toBe(assistantTurnDiffSummary);
  });

  it("folds settled-turn commentary and work behind a Worked-for row", () => {
    const timelineEntries = [
      {
        id: "user-entry",
        kind: "message" as const,
        createdAt: "2026-01-01T00:00:00Z",
        message: {
          id: "user-1" as never,
          role: "user" as const,
          text: "Build it",
          turnId: null,
          createdAt: "2026-01-01T00:00:00Z",
          updatedAt: "2026-01-01T00:00:00Z",
          streaming: false,
        },
      },
      {
        id: "assistant-thought-entry",
        kind: "message" as const,
        createdAt: "2026-01-01T00:00:05Z",
        message: {
          id: "assistant-thought" as never,
          role: "assistant" as const,
          text: "Looking around first.",
          turnId: "turn-1" as never,
          createdAt: "2026-01-01T00:00:05Z",
          updatedAt: "2026-01-01T00:00:06Z",
          streaming: false,
        },
      },
      {
        id: "work-entry-1",
        kind: "work" as const,
        createdAt: "2026-01-01T00:00:08Z",
        entry: {
          id: "work-1",
          createdAt: "2026-01-01T00:00:08Z",
          turnId: "turn-1" as never,
          label: "Ran command",
          tone: "tool" as const,
        },
      },
      {
        id: "assistant-final-entry",
        kind: "message" as const,
        createdAt: "2026-01-01T00:00:20Z",
        message: {
          id: "assistant-final" as never,
          role: "assistant" as const,
          text: "Done",
          turnId: "turn-1" as never,
          createdAt: "2026-01-01T00:00:20Z",
          updatedAt: "2026-01-01T00:00:22Z",
          streaming: false,
        },
      },
    ];

    const collapsedRows = deriveMessagesTimelineRows({
      timelineEntries,
      isWorking: false,
      activeTurnStartedAt: null,
      turnDiffSummaryByAssistantMessageId: new Map(),
      revertTurnCountByUserMessageId: new Map(),
    });

    const foldRow = collapsedRows.find(
      (row): row is Extract<(typeof collapsedRows)[number], { kind: "turn-fold" }> =>
        row.kind === "turn-fold",
    );
    expect(foldRow?.turnId).toBe("turn-1");
    expect(foldRow?.expanded).toBe(false);
    // User message boundary (00:00:00) → terminal message updatedAt (00:00:22).
    expect(foldRow?.label).toBe("Worked for 22s");
    expect(collapsedRows.map((row) => row.id)).toEqual([
      "user-entry",
      "turn-fold:turn-1",
      "assistant-final-entry",
    ]);

    const expandedRows = deriveMessagesTimelineRows({
      timelineEntries,
      expandedTurnIds: new Set(["turn-1" as never]),
      isWorking: false,
      activeTurnStartedAt: null,
      turnDiffSummaryByAssistantMessageId: new Map(),
      revertTurnCountByUserMessageId: new Map(),
    });

    expect(expandedRows.map((row) => row.id)).toEqual([
      "user-entry",
      "turn-fold:turn-1",
      "assistant-thought-entry",
      "work-activity:work-entry-1",
      "assistant-final-entry",
    ]);
    expect(
      expandedRows.find((row) => row.kind === "turn-fold" && row.expanded === true),
    ).toBeDefined();
  });

  it("derives a sane duration for a steer-superseded turn with one instant commentary message", () => {
    // A steer ends the previous turn early: its only message completes the
    // instant it is created, and trailing work entries land after it. The
    // fold duration must span from the user message that started the turn to
    // the last entry, not message createdAt → message updatedAt (~0ms).
    const rows = deriveMessagesTimelineRows({
      timelineEntries: [
        {
          id: "user-entry",
          kind: "message",
          createdAt: "2026-01-01T00:00:00Z",
          message: {
            id: "user-1" as never,
            role: "user" as const,
            text: "do it once more",
            turnId: null,
            createdAt: "2026-01-01T00:00:00Z",
            updatedAt: "2026-01-01T00:00:00Z",
            streaming: false,
          },
        },
        {
          id: "assistant-commentary-entry",
          kind: "message",
          createdAt: "2026-01-01T00:00:09Z",
          message: {
            id: "assistant-commentary" as never,
            role: "assistant" as const,
            text: "Kicking off call 1.",
            turnId: "turn-1" as never,
            createdAt: "2026-01-01T00:00:09Z",
            updatedAt: "2026-01-01T00:00:09Z",
            streaming: false,
          },
        },
        {
          id: "work-entry-1",
          kind: "work",
          createdAt: "2026-01-01T00:00:12Z",
          entry: {
            id: "work-1",
            createdAt: "2026-01-01T00:00:12Z",
            turnId: "turn-1" as never,
            label: "Ran command",
            tone: "tool" as const,
          },
        },
        {
          id: "steer-user-entry",
          kind: "message",
          createdAt: "2026-01-01T00:00:14Z",
          message: {
            id: "user-2" as never,
            role: "user" as const,
            text: "actually do 15",
            turnId: null,
            createdAt: "2026-01-01T00:00:14Z",
            updatedAt: "2026-01-01T00:00:14Z",
            streaming: false,
          },
        },
        {
          id: "assistant-next-turn-entry",
          kind: "message",
          createdAt: "2026-01-01T00:00:17Z",
          message: {
            id: "assistant-next" as never,
            role: "assistant" as const,
            text: "One down — adjusting.",
            turnId: "turn-2" as never,
            createdAt: "2026-01-01T00:00:17Z",
            updatedAt: "2026-01-01T00:00:17Z",
            streaming: true,
          },
        },
      ],
      latestTurn: {
        turnId: "turn-2" as never,
        state: "running",
        startedAt: "2026-01-01T00:00:14Z",
        completedAt: null,
      },
      isWorking: true,
      activeTurnStartedAt: "2026-01-01T00:00:14Z",
      turnDiffSummaryByAssistantMessageId: new Map(),
      revertTurnCountByUserMessageId: new Map(),
    });

    const foldRow = rows.find(
      (row): row is Extract<(typeof rows)[number], { kind: "turn-fold" }> =>
        row.kind === "turn-fold",
    );
    // User message (00:00:00) → trailing work entry (00:00:12).
    expect(foldRow?.turnId).toBe("turn-1");
    expect(foldRow?.label).toBe("Worked for 12s");
  });

  it("uses latest-turn timings and the stopped label for an interrupted latest turn", () => {
    const rows = deriveMessagesTimelineRows({
      timelineEntries: [
        {
          id: "work-entry-1",
          kind: "work",
          createdAt: "2026-01-01T00:00:05Z",
          entry: {
            id: "work-1",
            createdAt: "2026-01-01T00:00:05Z",
            turnId: "turn-1" as never,
            label: "Ran command",
            tone: "tool" as const,
          },
        },
      ],
      latestTurn: {
        turnId: "turn-1" as never,
        state: "interrupted",
        startedAt: "2026-01-01T00:00:00Z",
        completedAt: "2026-01-01T00:00:47Z",
      },
      isWorking: false,
      activeTurnStartedAt: null,
      turnDiffSummaryByAssistantMessageId: new Map(),
      revertTurnCountByUserMessageId: new Map(),
    });

    expect(rows).toEqual([
      expect.objectContaining({
        kind: "turn-fold",
        turnId: "turn-1",
        label: "You stopped after 47s",
        expanded: false,
      }),
    ]);
  });

  it("keeps the previous turn folded while a newly sent message awaits its turn", () => {
    // Right after send, isWorking is true but latestTurn still points at the
    // previous, settled turn — it must stay folded through that window.
    const rows = deriveMessagesTimelineRows({
      timelineEntries: [
        {
          id: "work-entry-1",
          kind: "work",
          createdAt: "2026-01-01T00:00:05Z",
          entry: {
            id: "work-1",
            createdAt: "2026-01-01T00:00:05Z",
            turnId: "turn-1" as never,
            label: "Ran command",
            tone: "tool" as const,
          },
        },
        {
          id: "assistant-final-entry",
          kind: "message",
          createdAt: "2026-01-01T00:00:20Z",
          message: {
            id: "assistant-final" as never,
            role: "assistant",
            text: "Done",
            turnId: "turn-1" as never,
            createdAt: "2026-01-01T00:00:20Z",
            updatedAt: "2026-01-01T00:00:22Z",
            streaming: false,
          },
        },
        {
          id: "user-followup-entry",
          kind: "message",
          createdAt: "2026-01-01T00:01:00Z",
          message: {
            id: "user-followup" as never,
            role: "user",
            text: "yooo",
            turnId: null,
            createdAt: "2026-01-01T00:01:00Z",
            updatedAt: "2026-01-01T00:01:00Z",
            streaming: false,
          },
        },
      ],
      latestTurn: {
        turnId: "turn-1" as never,
        state: "completed",
        startedAt: "2026-01-01T00:00:00Z",
        completedAt: "2026-01-01T00:00:22Z",
      },
      isWorking: true,
      activeTurnStartedAt: "2026-01-01T00:01:00Z",
      turnDiffSummaryByAssistantMessageId: new Map(),
      revertTurnCountByUserMessageId: new Map(),
    });

    expect(rows.map((row) => row.id)).toEqual([
      "turn-fold:turn-1",
      "assistant-final-entry",
      "user-followup-entry",
      "working-indicator-row",
    ]);
    const finalRow = rows.find((row) => row.id === "assistant-final-entry");
    expect(finalRow?.kind === "message" && finalRow.showAssistantMeta).toBe(true);
  });

  it("settles the working row when the final assistant item is complete", () => {
    const rows = deriveMessagesTimelineRows({
      timelineEntries: [
        {
          id: "work-entry-before-final",
          kind: "work",
          createdAt: "2026-01-01T00:00:10Z",
          entry: {
            id: "work-before-final",
            createdAt: "2026-01-01T00:00:10Z",
            turnId: "turn-1" as never,
            label: "Edit file",
            tone: "tool" as const,
          },
        },
        {
          id: "assistant-final-entry",
          kind: "message",
          createdAt: "2026-01-01T00:00:20Z",
          message: {
            id: "assistant-final" as never,
            role: "assistant",
            text: "Done.",
            turnId: "turn-1" as never,
            createdAt: "2026-01-01T00:00:20Z",
            updatedAt: "2026-01-01T00:00:22Z",
            streaming: false,
          },
        },
      ],
      latestTurn: {
        turnId: "turn-1" as never,
        state: "running",
        startedAt: "2026-01-01T00:00:00Z",
        completedAt: null,
      },
      isWorking: true,
      activeTurnStartedAt: "2026-01-01T00:00:00Z",
      turnDiffSummaryByAssistantMessageId: new Map(),
      revertTurnCountByUserMessageId: new Map(),
    });

    expect(rows.some((row) => row.kind === "working")).toBe(false);
    expect(rows.some((row) => row.kind === "message" && row.showAssistantMeta)).toBe(true);
  });

  it("hides the working row once visible assistant text is streaming", () => {
    const rows = deriveMessagesTimelineRows({
      timelineEntries: [
        {
          id: "assistant-streaming-entry",
          kind: "message",
          createdAt: "2026-01-01T00:00:05Z",
          message: {
            id: "assistant-streaming" as never,
            role: "assistant",
            text: "Here is the answer so far",
            turnId: "turn-1" as never,
            createdAt: "2026-01-01T00:00:05Z",
            updatedAt: "2026-01-01T00:00:06Z",
            streaming: true,
          },
        },
      ],
      latestTurn: {
        turnId: "turn-1" as never,
        state: "running",
        startedAt: "2026-01-01T00:00:00Z",
        completedAt: null,
      },
      isWorking: true,
      activeTurnStartedAt: "2026-01-01T00:00:00Z",
      turnDiffSummaryByAssistantMessageId: new Map(),
      revertTurnCountByUserMessageId: new Map(),
    });

    expect(rows.map((row) => row.id)).toEqual(["assistant-streaming-entry"]);
  });

  it("keeps the working row when only an older turn is still marked streaming", () => {
    const rows = deriveMessagesTimelineRows({
      timelineEntries: [
        {
          id: "stale-streaming-entry",
          kind: "message",
          createdAt: "2026-01-01T00:00:05Z",
          message: {
            id: "stale-streaming" as never,
            role: "assistant",
            text: "Interrupted answer",
            turnId: "turn-1" as never,
            createdAt: "2026-01-01T00:00:05Z",
            updatedAt: "2026-01-01T00:00:06Z",
            streaming: true,
          },
        },
      ],
      latestTurn: {
        turnId: "turn-2" as never,
        state: "running",
        startedAt: "2026-01-01T00:01:00Z",
        completedAt: null,
      },
      isWorking: true,
      activeTurnStartedAt: "2026-01-01T00:01:00Z",
      turnDiffSummaryByAssistantMessageId: new Map(),
      revertTurnCountByUserMessageId: new Map(),
    });

    expect(rows.map((row) => row.id)).toEqual(["stale-streaming-entry", "working-indicator-row"]);
  });

  it("keeps the working row when a finished assistant paragraph precedes a pending tool call", () => {
    const entries = [
      {
        id: "commentary-1",
        kind: "message" as const,
        createdAt: "2026-01-01T00:00:05Z",
        message: {
          id: "commentary-1-message" as never,
          role: "assistant" as const,
          text: "Checking the first file.",
          turnId: "turn-1" as never,
          createdAt: "2026-01-01T00:00:05Z",
          updatedAt: "2026-01-01T00:00:06Z",
          streaming: false,
        },
      },
      {
        id: "commentary-2",
        kind: "message" as const,
        createdAt: "2026-01-01T00:00:07Z",
        message: {
          id: "commentary-2-message" as never,
          role: "assistant" as const,
          text: "I've added the fix and am checking those tests now.",
          turnId: "turn-1" as never,
          createdAt: "2026-01-01T00:00:07Z",
          updatedAt: "2026-01-01T00:00:08Z",
          streaming: false,
        },
      },
    ];
    const latestTurn = {
      turnId: "turn-1" as never,
      state: "running" as const,
      startedAt: "2026-01-01T00:00:00Z",
      completedAt: null,
    };
    const base = {
      timelineEntries: entries,
      latestTurn,
      isWorking: true,
      activeTurnStartedAt: "2026-01-01T00:00:00Z",
      turnDiffSummaryByAssistantMessageId: new Map(),
      revertTurnCountByUserMessageId: new Map(),
    };

    const whileProviderRunning = deriveMessagesTimelineRows({
      ...base,
      runningTurnId: "turn-1" as never,
    });
    expect(whileProviderRunning.map((row) => row.id)).toContain("working-indicator-row");

    // Once the provider no longer reports the turn as running, the finished
    // tail is accepted as completion (existing fallback behavior).
    const afterProviderSettled = deriveMessagesTimelineRows({
      ...base,
      runningTurnId: null,
    });
    expect(afterProviderSettled.map((row) => row.id)).not.toContain("working-indicator-row");
  });

  it("does not fold the active in-progress turn", () => {
    const rows = deriveMessagesTimelineRows({
      timelineEntries: [
        {
          id: "assistant-thought-entry",
          kind: "message",
          createdAt: "2026-01-01T00:00:05Z",
          message: {
            id: "assistant-thought" as never,
            role: "assistant",
            text: "Working on it.",
            turnId: "turn-1" as never,
            createdAt: "2026-01-01T00:00:05Z",
            updatedAt: "2026-01-01T00:00:06Z",
            streaming: false,
          },
        },
        {
          id: "work-entry-1",
          kind: "work",
          createdAt: "2026-01-01T00:00:08Z",
          entry: {
            id: "work-1",
            createdAt: "2026-01-01T00:00:08Z",
            turnId: "turn-1" as never,
            label: "Ran command",
            tone: "tool" as const,
          },
        },
      ],
      latestTurn: {
        turnId: "turn-1" as never,
        state: "running",
        startedAt: "2026-01-01T00:00:00Z",
        completedAt: null,
      },
      isWorking: true,
      activeTurnStartedAt: "2026-01-01T00:00:00Z",
      turnDiffSummaryByAssistantMessageId: new Map(),
      revertTurnCountByUserMessageId: new Map(),
    });

    expect(rows.some((row) => row.kind === "turn-fold")).toBe(false);
    expect(rows.map((row) => row.id)).toEqual([
      "assistant-thought-entry",
      "work-activity:work-entry-1",
      "working-indicator-row",
    ]);
  });

  it("does not fold the session's running turn when latestTurn regresses", () => {
    const rows = deriveMessagesTimelineRows({
      timelineEntries: [
        {
          id: "previous-work-entry",
          kind: "work",
          createdAt: "2026-01-01T00:00:05Z",
          entry: {
            id: "previous-work",
            createdAt: "2026-01-01T00:00:05Z",
            turnId: "turn-1" as never,
            label: "Read files",
            tone: "tool" as const,
          },
        },
        {
          id: "user-followup-entry",
          kind: "message",
          createdAt: "2026-01-01T00:01:00Z",
          message: {
            id: "user-followup" as never,
            role: "user",
            text: "continue",
            turnId: null,
            createdAt: "2026-01-01T00:01:00Z",
            updatedAt: "2026-01-01T00:01:00Z",
            streaming: false,
          },
        },
        {
          id: "running-work-entry",
          kind: "work",
          createdAt: "2026-01-01T00:01:05Z",
          entry: {
            id: "running-work",
            createdAt: "2026-01-01T00:01:05Z",
            turnId: "turn-2" as never,
            label: "Searched files",
            tone: "tool" as const,
          },
        },
      ],
      latestTurn: {
        turnId: "turn-1" as never,
        state: "completed",
        startedAt: "2026-01-01T00:00:00Z",
        completedAt: "2026-01-01T00:00:25Z",
      },
      runningTurnId: "turn-2" as never,
      isWorking: true,
      activeTurnStartedAt: "2026-01-01T00:01:00Z",
      turnDiffSummaryByAssistantMessageId: new Map(),
      revertTurnCountByUserMessageId: new Map(),
    });

    expect(rows.filter((row) => row.kind === "turn-fold").map((row) => row.turnId)).toEqual([
      "turn-1",
    ]);
    expect(rows.map((row) => row.id)).toContain("work-activity:running-work-entry");
  });

  it("only shows assistant metadata on the terminal assistant message", () => {
    const rows = deriveMessagesTimelineRows({
      timelineEntries: [
        {
          id: "assistant-thought-entry",
          kind: "message",
          createdAt: "2026-01-01T00:00:10Z",
          message: {
            id: "assistant-thought" as never,
            role: "assistant",
            text: "Checking first.",
            turnId: "turn-1" as never,
            createdAt: "2026-01-01T00:00:10Z",
            updatedAt: "2026-01-01T00:00:11Z",
            streaming: false,
          },
        },
        {
          id: "assistant-final-entry",
          kind: "message",
          createdAt: "2026-01-01T00:00:20Z",
          message: {
            id: "assistant-final" as never,
            role: "assistant",
            text: "Done.",
            turnId: "turn-1" as never,
            createdAt: "2026-01-01T00:00:20Z",
            updatedAt: "2026-01-01T00:00:30Z",
            streaming: false,
          },
        },
      ],
      expandedTurnIds: new Set(["turn-1" as never]),
      isWorking: false,
      activeTurnStartedAt: null,
      turnDiffSummaryByAssistantMessageId: new Map(),
      revertTurnCountByUserMessageId: new Map(),
    });

    const assistantRows = rows.filter(
      (row): row is Extract<(typeof rows)[number], { kind: "message" }> =>
        row.kind === "message" && row.message.role === "assistant",
    );

    expect(assistantRows.map((row) => row.showAssistantMeta)).toEqual([false, true]);
  });

  it("withholds assistant metadata while the active turn is still in progress", () => {
    const rows = deriveMessagesTimelineRows({
      timelineEntries: [
        {
          id: "assistant-thought-entry",
          kind: "message",
          createdAt: "2026-01-01T00:00:10Z",
          message: {
            id: "assistant-thought" as never,
            role: "assistant",
            text: "Working on it.",
            turnId: "turn-1" as never,
            createdAt: "2026-01-01T00:00:10Z",
            updatedAt: "2026-01-01T00:00:11Z",
            streaming: false,
          },
        },
      ],
      latestTurn: {
        turnId: "turn-1" as never,
        state: "running",
        startedAt: "2026-01-01T00:00:00Z",
        completedAt: null,
      },
      isWorking: true,
      activeTurnStartedAt: "2026-01-01T00:00:00Z",
      turnDiffSummaryByAssistantMessageId: new Map(),
      revertTurnCountByUserMessageId: new Map(),
    });

    const assistantRow = rows.find(
      (row): row is Extract<(typeof rows)[number], { kind: "message" }> =>
        row.kind === "message" && row.message.role === "assistant",
    );

    expect(assistantRow?.showAssistantMeta).toBe(false);
    expect(assistantRow?.showAssistantCopyButton).toBe(false);
  });

  it("keeps in-progress tool rows visible while suppressing neutral work", () => {
    const rows = deriveMessagesTimelineRows({
      timelineEntries: [
        {
          id: "running-edit",
          kind: "work",
          createdAt: "2026-01-01T00:00:01Z",
          entry: {
            id: "running-edit",
            createdAt: "2026-01-01T00:00:01Z",
            label: "Edit file",
            tone: "tool",
            toolLifecycleStatus: "inProgress",
          },
        },
        {
          id: "neutral-tool",
          kind: "work",
          createdAt: "2026-01-01T00:00:02Z",
          entry: {
            id: "neutral-tool",
            createdAt: "2026-01-01T00:00:02Z",
            label: "Tool",
            tone: "thinking",
          },
        },
      ],
      isWorking: false,
      activeTurnStartedAt: null,
      turnDiffSummaryByAssistantMessageId: new Map(),
      revertTurnCountByUserMessageId: new Map(),
    });

    expect(rows.map((row) => row.id)).toEqual(["work-activity:running-edit"]);
    expect(rows[0]).toMatchObject({ groupedEntries: [{ id: "running-edit" }] });
  });

  it("collapses a run of tool calls into one expandable activity row", () => {
    const timelineEntries = [
      {
        id: "work-entry-1",
        kind: "work" as const,
        createdAt: "2026-01-01T00:00:01Z",
        entry: {
          id: "work-1",
          createdAt: "2026-01-01T00:00:01Z",
          label: "read",
          detail: "Reading package.json",
          tone: "tool" as const,
        },
      },
      {
        id: "work-entry-2",
        kind: "work" as const,
        createdAt: "2026-01-01T00:00:02Z",
        entry: {
          id: "work-2",
          createdAt: "2026-01-01T00:00:02Z",
          label: "edit",
          detail: "Editing MessagesTimeline.tsx",
          tone: "tool" as const,
        },
      },
      {
        id: "work-entry-3",
        kind: "work" as const,
        createdAt: "2026-01-01T00:00:03Z",
        entry: {
          id: "work-3",
          createdAt: "2026-01-01T00:00:03Z",
          label: "test",
          detail: "Running tests",
          tone: "tool" as const,
        },
      },
    ];

    const baseInput = {
      timelineEntries,
      isWorking: false,
      activeTurnStartedAt: null,
      turnDiffSummaryByAssistantMessageId: new Map(),
      revertTurnCountByUserMessageId: new Map(),
    };
    const collapsedRows = deriveMessagesTimelineRows(baseInput);
    const expandedRows = deriveMessagesTimelineRows({
      ...baseInput,
      expandedWorkGroupIds: new Set(["work-group:work-entry-1"]),
    });

    expect(collapsedRows.map((row) => row.id)).toEqual(["work-activity:work-entry-1"]);
    expect(collapsedRows[0]).toMatchObject({
      kind: "work-activity",
      groupId: "work-group:work-entry-1",
      groupedEntries: [{ id: "work-1" }, { id: "work-2" }, { id: "work-3" }],
      activeEntry: null,
      expanded: false,
      summary: "Used 3 tools",
    });
    expect(expandedRows.map((row) => row.id)).toEqual(["work-activity:work-entry-1"]);
    expect(expandedRows[0]).toMatchObject({ expanded: true });
  });

  it("tracks the latest running tool call as the activity row status", () => {
    const timelineEntries = [
      {
        id: "work-old",
        kind: "work" as const,
        createdAt: "2026-01-01T00:00:01Z",
        entry: {
          id: "old",
          createdAt: "2026-01-01T00:00:01Z",
          turnId: "turn-1" as never,
          label: "read",
          tone: "tool" as const,
          toolLifecycleStatus: "completed" as const,
        },
      },
      {
        id: "work-recent",
        kind: "work" as const,
        createdAt: "2026-01-01T00:00:02Z",
        entry: {
          id: "recent",
          createdAt: "2026-01-01T00:00:02Z",
          turnId: "turn-1" as never,
          label: "edit",
          tone: "tool" as const,
          toolLifecycleStatus: "completed" as const,
        },
      },
      {
        id: "work-active",
        kind: "work" as const,
        createdAt: "2026-01-01T00:00:03Z",
        entry: {
          id: "active",
          createdAt: "2026-01-01T00:00:03Z",
          turnId: "turn-1" as never,
          label: "test",
          tone: "tool" as const,
          toolLifecycleStatus: "inProgress" as const,
        },
      },
      {
        id: "work-active-2",
        kind: "work" as const,
        createdAt: "2026-01-01T00:00:04Z",
        entry: {
          id: "active-2",
          createdAt: "2026-01-01T00:00:04Z",
          turnId: "turn-1" as never,
          label: "run tests",
          tone: "tool" as const,
          toolLifecycleStatus: "inProgress" as const,
        },
      },
    ];
    const rows = deriveMessagesTimelineRows({
      timelineEntries,
      latestTurn: {
        turnId: "turn-1" as never,
        state: "running",
        startedAt: "2026-01-01T00:00:00Z",
        completedAt: null,
      },
      isWorking: true,
      activeTurnStartedAt: null,
      turnDiffSummaryByAssistantMessageId: new Map(),
      revertTurnCountByUserMessageId: new Map(),
    });

    expect(rows.map((row) => row.id)).toEqual(["work-activity:work-old", "working-indicator-row"]);
    expect(rows[0]).toMatchObject({
      activeEntry: { id: "active-2" },
      groupedEntries: [{ id: "old" }, { id: "recent" }, { id: "active" }, { id: "active-2" }],
    });
  });
});

describe("computeStableMessagesTimelineRows", () => {
  it("returns the previous result when row order and content are unchanged", () => {
    const firstUserMessage = {
      id: "user-1" as never,
      role: "user" as const,
      text: "First",
      turnId: null,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
      streaming: false,
    };
    const secondUserMessage = {
      id: "user-2" as never,
      role: "user" as const,
      text: "Second",
      turnId: null,
      createdAt: "2026-01-01T00:00:10Z",
      updatedAt: "2026-01-01T00:00:10Z",
      streaming: false,
    };

    const rows = deriveMessagesTimelineRows({
      timelineEntries: [
        {
          id: "entry-user-1",
          kind: "message",
          createdAt: firstUserMessage.createdAt,
          message: firstUserMessage,
        },
        {
          id: "entry-user-2",
          kind: "message",
          createdAt: secondUserMessage.createdAt,
          message: secondUserMessage,
        },
      ],
      isWorking: false,
      activeTurnStartedAt: null,
      turnDiffSummaryByAssistantMessageId: new Map(),
      revertTurnCountByUserMessageId: new Map(),
    });

    const initial = computeStableMessagesTimelineRows(rows, {
      byId: new Map(),
      result: [],
    });

    const repeated = computeStableMessagesTimelineRows(rows, initial);

    expect(repeated).toBe(initial);
    expect(repeated.result).toBe(initial.result);
  });

  it("reuses work rows when equivalent timeline derivations create new grouped arrays", () => {
    const firstWorkEntry = {
      id: "work-1",
      createdAt: "2026-01-01T00:00:00Z",
      label: "thinking",
      detail: "Inspecting repository state",
      tone: "thinking" as const,
    };
    const secondWorkEntry = {
      id: "work-2",
      createdAt: "2026-01-01T00:00:01Z",
      label: "read",
      detail: "Reading package.json",
      tone: "tool" as const,
    };

    const createRows = () =>
      deriveMessagesTimelineRows({
        timelineEntries: [
          {
            id: "entry-work-1",
            kind: "work",
            createdAt: firstWorkEntry.createdAt,
            entry: firstWorkEntry,
          },
          {
            id: "entry-work-2",
            kind: "work",
            createdAt: secondWorkEntry.createdAt,
            entry: secondWorkEntry,
          },
        ],
        isWorking: false,
        activeTurnStartedAt: null,
        turnDiffSummaryByAssistantMessageId: new Map(),
        revertTurnCountByUserMessageId: new Map(),
      });

    const firstRows = createRows();
    const initial = computeStableMessagesTimelineRows(firstRows, {
      byId: new Map(),
      result: [],
    });
    const secondRows = createRows();

    expect(secondRows[0]).not.toBe(firstRows[0]);

    const repeated = computeStableMessagesTimelineRows(secondRows, initial);

    expect(repeated).toBe(initial);
    expect(repeated.result[0]).toBe(initial.result[0]);
  });

  it("returns a new result when row order changes without content changes", () => {
    const firstUserMessage = {
      id: "user-1" as never,
      role: "user" as const,
      text: "First",
      turnId: null,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
      streaming: false,
    };
    const secondUserMessage = {
      id: "user-2" as never,
      role: "user" as const,
      text: "Second",
      turnId: null,
      createdAt: "2026-01-01T00:00:10Z",
      updatedAt: "2026-01-01T00:00:10Z",
      streaming: false,
    };

    const firstRows = deriveMessagesTimelineRows({
      timelineEntries: [
        {
          id: "entry-user-1",
          kind: "message",
          createdAt: firstUserMessage.createdAt,
          message: firstUserMessage,
        },
        {
          id: "entry-user-2",
          kind: "message",
          createdAt: secondUserMessage.createdAt,
          message: secondUserMessage,
        },
      ],
      isWorking: false,
      activeTurnStartedAt: null,
      turnDiffSummaryByAssistantMessageId: new Map(),
      revertTurnCountByUserMessageId: new Map(),
    });

    const initial = computeStableMessagesTimelineRows(firstRows, {
      byId: new Map(),
      result: [],
    });

    const reordered = computeStableMessagesTimelineRows([firstRows[1]!, firstRows[0]!], initial);

    expect(reordered).not.toBe(initial);
    expect(reordered.result).toEqual([initial.result[1], initial.result[0]]);
  });
});

describe("Claude Code tool presentation", () => {
  it("keys a Claude dynamic tool call on its title because it has no toolName", () => {
    expect(resolveWorkEntryToolKey({ itemType: "dynamic_tool_call", toolTitle: "Bash" })).toBe(
      "Bash",
    );
    expect(
      resolveWorkEntryToolKey({
        itemType: "dynamic_tool_call",
        toolName: "sparky_thread_read",
        toolTitle: "Read thread",
      }),
    ).toBe("sparky_thread_read");
    expect(resolveWorkEntryToolKey({ itemType: "mcp_tool_call", toolTitle: "Bash" })).toBe(
      undefined,
    );
  });

  it("gives Claude Code tools readable headings, case-insensitively", () => {
    expect(claudeCodeToolHeading("Bash")).toBe("Run command");
    expect(claudeCodeToolHeading("webfetch")).toBe("Fetch web page");
    expect(claudeCodeToolHeading("TodoWrite")).toBe("Update to-do list");
    expect(claudeCodeToolHeading("Glob")).toBe("Find files");
    expect(claudeCodeToolHeading("SomeCustomTool")).toBeUndefined();
    expect(claudeCodeToolHeading(undefined)).toBeUndefined();
  });
});

describe("visual replies in the timeline", () => {
  it("attaches tagged and untagged results to the same terminal messages in display order", () => {
    const createdAt = "2026-01-01T00:00:00Z";
    const message = (id: string, role: "user" | "assistant", turnId: string | null) => ({
      id,
      kind: "message" as const,
      createdAt,
      message: {
        id: id as never,
        role,
        text: id,
        turnId: turnId as never,
        createdAt,
        updatedAt: createdAt,
        streaming: false,
      },
    });
    const reply = (id: string, turnId: string | null) => ({
      id,
      kind: "work" as const,
      createdAt,
      entry: {
        id,
        turnId: turnId as never,
        createdAt,
        label: id,
        tone: "tool" as const,
        toolName: " HTML_RENDER ",
      },
    });
    const rows = deriveMessagesTimelineRows({
      timelineEntries: [
        message("user-a", "user", "turn-a"),
        reply("alpha-1", "turn-a"),
        message("interim-a", "assistant", "turn-a"),
        reply("alpha-2", "turn-a"),
        reply("unscoped-a", null),
        message("final-a", "assistant", "turn-a"),
        reply("must-not-cross-user", null),
        message("user-b", "user", "turn-b"),
        reply("beta-1", "turn-b"),
        reply("unmatched", "not-in-timeline"),
        message("final-b", "assistant", "turn-b"),
      ],
      isWorking: false,
      activeTurnStartedAt: null,
      turnDiffSummaryByAssistantMessageId: new Map(),
      revertTurnCountByUserMessageId: new Map(),
    });
    expect(
      rows.flatMap((row) =>
        row.kind === "message" && row.visualReplyEntries?.length
          ? [[row.message.id, row.visualReplyEntries.map((reply) => reply.id)]]
          : [],
      ),
    ).toEqual([
      ["final-a", ["alpha-1", "alpha-2", "unscoped-a"]],
      ["final-b", ["beta-1"]],
    ]);
  });
});
