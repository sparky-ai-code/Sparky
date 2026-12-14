import { describe, expect, it } from "vite-plus/test";

import {
  CheckpointRef,
  EventId,
  MessageId,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  TurnId,
} from "@sparky/contracts";
import type { OrchestrationThread } from "@sparky/contracts";

import { applyThreadDetailEvent } from "./threadReducer.ts";

const baseEventFields = {
  eventId: EventId.make("event-1"),
  commandId: null,
  causationEventId: null,
  correlationId: null,
  metadata: {},
} as const;

const baseThread: OrchestrationThread = {
  id: ThreadId.make("thread-1"),
  projectId: ProjectId.make("project-1"),
  title: "Test Thread",
  modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" },
  runtimeMode: "full-access",
  interactionMode: "default",
  branch: null,
  worktreePath: null,
  latestTurn: null,
  createdAt: "2026-04-01T00:00:00.000Z",
  updatedAt: "2026-04-01T00:00:00.000Z",
  archivedAt: null,
  deletedAt: null,
  messages: [],
  proposedPlans: [],
  activities: [],
  checkpoints: [],
  session: null,
};

describe("applyThreadDetailEvent", () => {
  describe("project events", () => {
    it("returns unchanged for project.created", () => {
      const result = applyThreadDetailEvent(baseThread, {
        ...baseEventFields,
        sequence: 1,
        occurredAt: "2026-04-01T01:00:00.000Z",
        aggregateKind: "project",
        aggregateId: ProjectId.make("project-1"),
        type: "project.created",
        payload: {
          projectId: ProjectId.make("project-1"),
          title: "Sparky",
          workspaceRoot: "/repo",
          repositoryIdentity: null,
          defaultModelSelection: null,
          scripts: [],
          createdAt: "2026-04-01T01:00:00.000Z",
          updatedAt: "2026-04-01T01:00:00.000Z",
          deletedAt: null,
        },
      } as any);
      expect(result.kind).toBe("unchanged");
    });
  });

  describe("thread.created", () => {
    it("creates a fresh thread", () => {
      const result = applyThreadDetailEvent(baseThread, {
        ...baseEventFields,
        sequence: 1,
        occurredAt: "2026-04-01T01:00:00.000Z",
        aggregateKind: "thread",
        aggregateId: ThreadId.make("thread-2"),
        type: "thread.created",
        payload: {
          threadId: ThreadId.make("thread-2"),
          projectId: ProjectId.make("project-1"),
          title: "New Thread",
          modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" },
          runtimeMode: "full-access",
          interactionMode: "default",
          branch: "main",
          worktreePath: null,
          createdAt: "2026-04-01T01:00:00.000Z",
          updatedAt: "2026-04-01T01:00:00.000Z",
        },
      });

      expect(result.kind).toBe("updated");
      if (result.kind === "updated") {
        expect(result.thread.id).toBe("thread-2");
        expect(result.thread.title).toBe("New Thread");
        expect(result.thread.branch).toBe("main");
        expect(result.thread.messages).toEqual([]);
        expect(result.thread.session).toBeNull();
      }
    });
  });

  describe("thread.deleted", () => {
    it("returns deleted signal", () => {
      const result = applyThreadDetailEvent(baseThread, {
        ...baseEventFields,
        sequence: 2,
        occurredAt: "2026-04-01T02:00:00.000Z",
        aggregateKind: "thread",
        aggregateId: ThreadId.make("thread-1"),
        type: "thread.deleted",
        payload: {
          threadId: ThreadId.make("thread-1"),
          deletedAt: "2026-04-01T02:00:00.000Z",
        },
      });
      expect(result.kind).toBe("deleted");
    });
  });

  describe("thread.archived / thread.unarchived", () => {
    it("sets archivedAt", () => {
      const result = applyThreadDetailEvent(baseThread, {
        ...baseEventFields,
        sequence: 3,
        occurredAt: "2026-04-01T03:00:00.000Z",
        aggregateKind: "thread",
        aggregateId: ThreadId.make("thread-1"),
        type: "thread.archived",
        payload: {
          threadId: ThreadId.make("thread-1"),
          archivedAt: "2026-04-01T03:00:00.000Z",
          updatedAt: "2026-04-01T03:00:00.000Z",
        },
      });

      expect(result.kind).toBe("updated");
      if (result.kind === "updated") {
        expect(result.thread.archivedAt).toBe("2026-04-01T03:00:00.000Z");
      }
    });

    it("clears archivedAt", () => {
      const archivedThread = { ...baseThread, archivedAt: "2026-04-01T03:00:00.000Z" };
      const result = applyThreadDetailEvent(archivedThread, {
        ...baseEventFields,
        sequence: 4,
        occurredAt: "2026-04-01T04:00:00.000Z",
        aggregateKind: "thread",
        aggregateId: ThreadId.make("thread-1"),
        type: "thread.unarchived",
        payload: {
          threadId: ThreadId.make("thread-1"),
          updatedAt: "2026-04-01T04:00:00.000Z",
        },
      });

      expect(result.kind).toBe("updated");
      if (result.kind === "updated") {
        expect(result.thread.archivedAt).toBeNull();
      }
    });
  });

  describe("thread.meta-updated", () => {
    it("patches title and branch", () => {
      const result = applyThreadDetailEvent(baseThread, {
        ...baseEventFields,
        sequence: 5,
        occurredAt: "2026-04-01T05:00:00.000Z",
        aggregateKind: "thread",
        aggregateId: ThreadId.make("thread-1"),
        type: "thread.meta-updated",
        payload: {
          threadId: ThreadId.make("thread-1"),
          title: "Updated Title",
          branch: "feature/demo",
          updatedAt: "2026-04-01T05:00:00.000Z",
        },
      });

      expect(result.kind).toBe("updated");
      if (result.kind === "updated") {
        expect(result.thread.title).toBe("Updated Title");
        expect(result.thread.branch).toBe("feature/demo");
        // Model selection should be unchanged since it wasn't in the payload
        expect(result.thread.modelSelection).toEqual(baseThread.modelSelection);
      }
    });
  });

  describe("thread.message-sent", () => {
    it("appends a new message", () => {
      const result = applyThreadDetailEvent(baseThread, {
        ...baseEventFields,
        sequence: 6,
        occurredAt: "2026-04-01T06:00:00.000Z",
        aggregateKind: "thread",
        aggregateId: ThreadId.make("thread-1"),
        type: "thread.message-sent",
        payload: {
          threadId: ThreadId.make("thread-1"),
          messageId: MessageId.make("msg-1"),
          role: "user",
          text: "Hello, world!",
          turnId: null,
          streaming: false,
          createdAt: "2026-04-01T06:00:00.000Z",
          updatedAt: "2026-04-01T06:00:00.000Z",
        },
      });

      expect(result.kind).toBe("updated");
      if (result.kind === "updated") {
        expect(result.thread.messages).toHaveLength(1);
        expect(result.thread.messages[0]?.text).toBe("Hello, world!");
      }
    });

    it("keeps the hidden flag on a live Commander-internal message", () => {
      const result = applyThreadDetailEvent(baseThread, {
        ...baseEventFields,
        sequence: 6,
        occurredAt: "2026-04-01T06:00:00.000Z",
        aggregateKind: "thread",
        aggregateId: ThreadId.make("thread-1"),
        type: "thread.message-sent",
        payload: {
          threadId: ThreadId.make("thread-1"),
          messageId: MessageId.make("msg-hidden"),
          role: "user",
          text: "New messages are waiting in your hidden inbox.",
          hidden: true,
          turnId: null,
          streaming: false,
          createdAt: "2026-04-01T06:00:00.000Z",
          updatedAt: "2026-04-01T06:00:00.000Z",
        },
      });

      expect(result.kind).toBe("updated");
      if (result.kind === "updated") {
        expect(result.thread.messages[0]).toMatchObject({ id: "msg-hidden", hidden: true });
      }
    });

    it("leaves visible messages without a hidden flag", () => {
      const result = applyThreadDetailEvent(baseThread, {
        ...baseEventFields,
        sequence: 6,
        occurredAt: "2026-04-01T06:00:00.000Z",
        aggregateKind: "thread",
        aggregateId: ThreadId.make("thread-1"),
        type: "thread.message-sent",
        payload: {
          threadId: ThreadId.make("thread-1"),
          messageId: MessageId.make("msg-visible"),
          role: "user",
          text: "Hello",
          turnId: null,
          streaming: false,
          createdAt: "2026-04-01T06:00:00.000Z",
          updatedAt: "2026-04-01T06:00:00.000Z",
        },
      });

      expect(result.kind).toBe("updated");
      if (result.kind === "updated") {
        expect(result.thread.messages[0]).not.toHaveProperty("hidden");
      }
    });

    it("appends text for streaming messages", () => {
      const threadWithMessage: OrchestrationThread = {
        ...baseThread,
        messages: [
          {
            id: MessageId.make("msg-2"),
            role: "assistant",
            text: "Hello",
            turnId: TurnId.make("turn-1"),
            streaming: true,
            createdAt: "2026-04-01T06:00:00.000Z",
            updatedAt: "2026-04-01T06:00:00.000Z",
          },
        ],
      };

      const result = applyThreadDetailEvent(threadWithMessage, {
        ...baseEventFields,
        sequence: 7,
        occurredAt: "2026-04-01T06:01:00.000Z",
        aggregateKind: "thread",
        aggregateId: ThreadId.make("thread-1"),
        type: "thread.message-sent",
        payload: {
          threadId: ThreadId.make("thread-1"),
          messageId: MessageId.make("msg-2"),
          role: "assistant",
          text: ", world!",
          turnId: TurnId.make("turn-1"),
          streaming: true,
          createdAt: "2026-04-01T06:00:00.000Z",
          updatedAt: "2026-04-01T06:01:00.000Z",
        },
      });

      expect(result.kind).toBe("updated");
      if (result.kind === "updated") {
        expect(result.thread.messages).toHaveLength(1);
        expect(result.thread.messages[0]?.text).toBe("Hello, world!");
      }
    });

    it("updates all matching rows but only rebinds checkpoints that change", () => {
      const turnId = TurnId.make("turn-1");
      const messageId = MessageId.make("msg-1");
      const message = {
        id: messageId,
        role: "assistant",
        text: "Hello",
        turnId,
        streaming: true,
        createdAt: baseThread.createdAt,
        updatedAt: baseThread.updatedAt,
      } as const;
      const other = { ...message, id: MessageId.make("msg-2") };
      const checkpoint = {
        turnId,
        checkpointTurnCount: 1,
        checkpointRef: CheckpointRef.make("ref-1"),
        status: "ready",
        files: [],
        assistantMessageId: null,
        completedAt: baseThread.createdAt,
      } as const;
      const unrelated = { ...checkpoint, turnId: TurnId.make("turn-2") };
      const bound = { ...checkpoint, assistantMessageId: messageId };
      const original = {
        ...baseThread,
        messages: Object.freeze([message, other, { ...message, text: "Hi" }]),
        checkpoints: Object.freeze([checkpoint, unrelated, bound]),
      };
      const delta = {
        ...baseEventFields,
        sequence: 7,
        occurredAt: "2026-04-01T06:01:00.000Z",
        aggregateKind: "thread",
        aggregateId: baseThread.id,
        type: "thread.message-sent",
        payload: {
          threadId: baseThread.id,
          messageId,
          role: "assistant",
          turnId,
          text: "!",
          streaming: true,
          createdAt: baseThread.createdAt,
          updatedAt: "2026-04-01T06:01:00.000Z",
        },
      } as const;

      const first = applyThreadDetailEvent(original, delta);
      if (first.kind !== "updated") throw new Error("expected an updated thread");
      expect(first.thread.messages).toEqual([
        { ...message, text: "Hello!" },
        other,
        { ...message, text: "Hi!" },
      ]);
      expect(first.thread.messages[1]).toBe(other);
      expect(first.thread.checkpoints[0]).toEqual(bound);
      expect(first.thread.checkpoints[1]).toBe(unrelated);
      expect(first.thread.checkpoints[2]).toBe(bound);
      expect(checkpoint.assistantMessageId).toBeNull();
      expect(message.text).toBe("Hello");

      const second = applyThreadDetailEvent(first.thread, { ...delta, sequence: 8 });
      if (second.kind !== "updated") throw new Error("expected an updated thread");
      expect(second.thread.messages[0]?.text).toBe("Hello!!");
      expect(second.thread.checkpoints).toBe(first.thread.checkpoints);
    });

    it("updates latestTurn for assistant messages with a turn", () => {
      const result = applyThreadDetailEvent(baseThread, {
        ...baseEventFields,
        sequence: 8,
        occurredAt: "2026-04-01T07:00:00.000Z",
        aggregateKind: "thread",
        aggregateId: ThreadId.make("thread-1"),
        type: "thread.message-sent",
        payload: {
          threadId: ThreadId.make("thread-1"),
          messageId: MessageId.make("msg-3"),
          role: "assistant",
          text: "Done.",
          turnId: TurnId.make("turn-1"),
          streaming: false,
          createdAt: "2026-04-01T07:00:00.000Z",
          updatedAt: "2026-04-01T07:00:00.000Z",
        },
      });

      expect(result.kind).toBe("updated");
      if (result.kind === "updated") {
        expect(result.thread.latestTurn?.turnId).toBe("turn-1");
        expect(result.thread.latestTurn?.state).toBe("completed");
        expect(result.thread.latestTurn?.assistantMessageId).toBe("msg-3");
      }
    });

    it("keeps latestTurn running for interim assistant messages while the session runs the turn", () => {
      const threadWithRunningSession: OrchestrationThread = {
        ...baseThread,
        session: {
          threadId: ThreadId.make("thread-1"),
          status: "running",
          providerName: "claude",
          runtimeMode: "full-access",
          activeTurnId: TurnId.make("turn-1"),
          lastError: null,
          updatedAt: "2026-04-01T06:59:00.000Z",
        },
        latestTurn: {
          turnId: TurnId.make("turn-1"),
          state: "running",
          requestedAt: "2026-04-01T06:59:00.000Z",
          startedAt: "2026-04-01T06:59:00.000Z",
          completedAt: null,
          assistantMessageId: null,
        },
      };

      const result = applyThreadDetailEvent(threadWithRunningSession, {
        ...baseEventFields,
        sequence: 8,
        occurredAt: "2026-04-01T07:00:00.000Z",
        aggregateKind: "thread",
        aggregateId: ThreadId.make("thread-1"),
        type: "thread.message-sent",
        payload: {
          threadId: ThreadId.make("thread-1"),
          messageId: MessageId.make("msg-3"),
          role: "assistant",
          text: "Interim commentary between tool calls.",
          turnId: TurnId.make("turn-1"),
          streaming: false,
          createdAt: "2026-04-01T07:00:00.000Z",
          updatedAt: "2026-04-01T07:00:00.000Z",
        },
      });

      expect(result.kind).toBe("updated");
      if (result.kind === "updated") {
        expect(result.thread.latestTurn?.state).toBe("running");
        expect(result.thread.latestTurn?.completedAt).toBeNull();
      }
    });
  });

  describe("thread.session-set", () => {
    it("settles a running latestTurn when the session leaves the running status", () => {
      const threadWithRunningTurn: OrchestrationThread = {
        ...baseThread,
        latestTurn: {
          turnId: TurnId.make("turn-1"),
          state: "running",
          requestedAt: "2026-04-01T07:00:00.000Z",
          startedAt: "2026-04-01T07:00:00.000Z",
          completedAt: null,
          assistantMessageId: MessageId.make("msg-3"),
        },
      };

      const result = applyThreadDetailEvent(threadWithRunningTurn, {
        ...baseEventFields,
        sequence: 9,
        occurredAt: "2026-04-01T08:00:00.000Z",
        aggregateKind: "thread",
        aggregateId: ThreadId.make("thread-1"),
        type: "thread.session-set",
        payload: {
          threadId: ThreadId.make("thread-1"),
          session: {
            threadId: ThreadId.make("thread-1"),
            status: "ready",
            providerName: "claude",
            runtimeMode: "full-access",
            activeTurnId: null,
            lastError: null,
            updatedAt: "2026-04-01T08:00:00.000Z",
          },
        },
      });

      expect(result.kind).toBe("updated");
      if (result.kind === "updated") {
        expect(result.thread.latestTurn?.state).toBe("completed");
        expect(result.thread.latestTurn?.completedAt).toBe("2026-04-01T08:00:00.000Z");
      }
    });

    it("updates session and latestTurn for a running session", () => {
      const result = applyThreadDetailEvent(baseThread, {
        ...baseEventFields,
        sequence: 9,
        occurredAt: "2026-04-01T08:00:00.000Z",
        aggregateKind: "thread",
        aggregateId: ThreadId.make("thread-1"),
        type: "thread.session-set",
        payload: {
          threadId: ThreadId.make("thread-1"),
          session: {
            threadId: ThreadId.make("thread-1"),
            status: "running",
            providerName: "codex",
            runtimeMode: "full-access",
            activeTurnId: TurnId.make("turn-1"),
            lastError: null,
            updatedAt: "2026-04-01T08:00:00.000Z",
          },
        },
      });

      expect(result.kind).toBe("updated");
      if (result.kind === "updated") {
        expect(result.thread.session?.status).toBe("running");
        expect(result.thread.latestTurn?.turnId).toBe("turn-1");
        expect(result.thread.latestTurn?.state).toBe("running");
      }
    });
  });

  describe("thread.session-stop-requested", () => {
    it("marks session as stopped", () => {
      const threadWithSession: OrchestrationThread = {
        ...baseThread,
        session: {
          threadId: ThreadId.make("thread-1"),
          status: "running",
          providerName: "codex",
          runtimeMode: "full-access",
          activeTurnId: TurnId.make("turn-1"),
          lastError: null,
          updatedAt: "2026-04-01T08:00:00.000Z",
        },
      };

      const result = applyThreadDetailEvent(threadWithSession, {
        ...baseEventFields,
        sequence: 10,
        occurredAt: "2026-04-01T09:00:00.000Z",
        aggregateKind: "thread",
        aggregateId: ThreadId.make("thread-1"),
        type: "thread.session-stop-requested",
        payload: {
          threadId: ThreadId.make("thread-1"),
          createdAt: "2026-04-01T09:00:00.000Z",
        },
      });

      expect(result.kind).toBe("updated");
      if (result.kind === "updated") {
        expect(result.thread.session?.status).toBe("stopped");
        expect(result.thread.session?.activeTurnId).toBeNull();
      }
    });

    it("returns unchanged when no session exists", () => {
      const result = applyThreadDetailEvent(baseThread, {
        ...baseEventFields,
        sequence: 10,
        occurredAt: "2026-04-01T09:00:00.000Z",
        aggregateKind: "thread",
        aggregateId: ThreadId.make("thread-1"),
        type: "thread.session-stop-requested",
        payload: {
          threadId: ThreadId.make("thread-1"),
          createdAt: "2026-04-01T09:00:00.000Z",
        },
      });
      expect(result.kind).toBe("unchanged");
    });
  });

  describe("thread.proposed-plan-upserted", () => {
    it("adds a proposed plan", () => {
      const result = applyThreadDetailEvent(baseThread, {
        ...baseEventFields,
        sequence: 11,
        occurredAt: "2026-04-01T10:00:00.000Z",
        aggregateKind: "thread",
        aggregateId: ThreadId.make("thread-1"),
        type: "thread.proposed-plan-upserted",
        payload: {
          threadId: ThreadId.make("thread-1"),
          proposedPlan: {
            id: "plan-1",
            turnId: TurnId.make("turn-1"),
            planMarkdown: "## Plan\n- Do stuff",
            implementedAt: null,
            implementationThreadId: null,
            createdAt: "2026-04-01T10:00:00.000Z",
            updatedAt: "2026-04-01T10:00:00.000Z",
          },
        },
      });

      expect(result.kind).toBe("updated");
      if (result.kind === "updated") {
        expect(result.thread.proposedPlans).toHaveLength(1);
        expect(result.thread.proposedPlans[0]?.id).toBe("plan-1");
      }
    });
  });

  describe("thread.activity-appended", () => {
    it("adds an activity", () => {
      const result = applyThreadDetailEvent(baseThread, {
        ...baseEventFields,
        sequence: 12,
        occurredAt: "2026-04-01T11:00:00.000Z",
        aggregateKind: "thread",
        aggregateId: ThreadId.make("thread-1"),
        type: "thread.activity-appended",
        payload: {
          threadId: ThreadId.make("thread-1"),
          activity: {
            id: EventId.make("activity-1"),
            tone: "tool",
            kind: "file-edit",
            summary: "Edited src/index.ts",
            payload: {},
            turnId: TurnId.make("turn-1"),
            createdAt: "2026-04-01T11:00:00.000Z",
          },
        },
      });

      expect(result.kind).toBe("updated");
      if (result.kind === "updated") {
        expect(result.thread.activities).toHaveLength(1);
        expect(result.thread.activities[0]?.kind).toBe("file-edit");
      }
    });

    it("orders late events and replaces every stale copy even in unsorted snapshots", () => {
      const activity = (id: string, sequence?: number, createdAt = baseThread.createdAt) => ({
        id: EventId.make(id),
        tone: "tool" as const,
        kind: "command",
        summary: id,
        payload: {},
        turnId: null,
        sequence,
        createdAt,
      });
      const first = activity("first", 0);
      const stale = activity("replacement", 5);
      const later = activity("later", 1, "2026-04-01T01:00:00.000Z");
      const tied = activity("tied", 1);
      const unsequenced = activity("unsequenced");
      const replacement = activity("replacement", 1);
      const event = {
        ...baseEventFields,
        sequence: 12,
        occurredAt: "2026-04-01T11:01:00.000Z",
        aggregateKind: "thread",
        aggregateId: baseThread.id,
        type: "thread.activity-appended",
        payload: { threadId: baseThread.id, activity: replacement },
      } as const;

      for (const activities of [
        [first, tied, later, stale, stale, unsequenced],
        [unsequenced, stale, first, later, stale, tied],
      ]) {
        const result = applyThreadDetailEvent(
          { ...baseThread, activities: Object.freeze(activities) },
          event,
        );
        if (result.kind !== "updated") throw new Error("expected an updated thread");
        const expected = [first, replacement, tied, later, unsequenced];
        expect(result.thread.activities).toHaveLength(expected.length);
        expected.forEach((entry, index) => expect(result.thread.activities[index]).toBe(entry));
        expect(result.thread.updatedAt).toBe(event.occurredAt);
      }
    });

    it("preserves the complete activity history when live events arrive", () => {
      const existingActivities = Array.from({ length: 129 }, (_, index) => ({
        id: EventId.make(`activity-${index}`),
        tone: "tool" as const,
        kind: "command",
        summary: `Ran command ${index}`,
        payload: {},
        turnId: TurnId.make("turn-1"),
        sequence: index,
        createdAt: "2026-04-01T11:00:00.000Z",
      }));
      const result = applyThreadDetailEvent(
        { ...baseThread, activities: existingActivities },
        {
          ...baseEventFields,
          sequence: 130,
          occurredAt: "2026-04-01T11:01:00.000Z",
          aggregateKind: "thread",
          aggregateId: ThreadId.make("thread-1"),
          type: "thread.activity-appended",
          payload: {
            threadId: ThreadId.make("thread-1"),
            activity: {
              id: EventId.make("activity-129"),
              tone: "tool",
              kind: "command",
              summary: "Ran command 129",
              payload: {},
              turnId: TurnId.make("turn-1"),
              sequence: 129,
              createdAt: "2026-04-01T11:01:00.000Z",
            },
          },
        },
      );

      expect(result.kind).toBe("updated");
      if (result.kind === "updated") {
        expect(result.thread.activities).toHaveLength(130);
        expect(result.thread.activities[0]?.id).toBe("activity-0");
      }
    });
  });

  describe("thread.turn-diff-completed", () => {
    it("adds a checkpoint and updates latestTurn", () => {
      const result = applyThreadDetailEvent(baseThread, {
        ...baseEventFields,
        sequence: 13,
        occurredAt: "2026-04-01T12:00:00.000Z",
        aggregateKind: "thread",
        aggregateId: ThreadId.make("thread-1"),
        type: "thread.turn-diff-completed",
        payload: {
          threadId: ThreadId.make("thread-1"),
          turnId: TurnId.make("turn-1"),
          checkpointTurnCount: 1,
          checkpointRef: CheckpointRef.make("ref-1"),
          status: "ready",
          files: [],
          assistantMessageId: MessageId.make("msg-3"),
          completedAt: "2026-04-01T12:00:00.000Z",
        },
      });

      expect(result.kind).toBe("updated");
      if (result.kind === "updated") {
        expect(result.thread.checkpoints).toHaveLength(1);
        expect(result.thread.latestTurn?.turnId).toBe("turn-1");
        expect(result.thread.latestTurn?.state).toBe("completed");
      }
    });
  });

  describe("thread.reverted", () => {
    it("filters entities to retained turns", () => {
      const threadWithData: OrchestrationThread = {
        ...baseThread,
        messages: [
          {
            id: MessageId.make("msg-1"),
            role: "user",
            text: "First",
            turnId: null,
            streaming: false,
            createdAt: "2026-04-01T01:00:00.000Z",
            updatedAt: "2026-04-01T01:00:00.000Z",
          },
          {
            id: MessageId.make("msg-2"),
            role: "assistant",
            text: "Response 1",
            turnId: TurnId.make("turn-1"),
            streaming: false,
            createdAt: "2026-04-01T02:00:00.000Z",
            updatedAt: "2026-04-01T02:00:00.000Z",
          },
          {
            id: MessageId.make("msg-3"),
            role: "assistant",
            text: "Response 2",
            turnId: TurnId.make("turn-2"),
            streaming: false,
            createdAt: "2026-04-01T03:00:00.000Z",
            updatedAt: "2026-04-01T03:00:00.000Z",
          },
        ],
        checkpoints: [
          {
            turnId: TurnId.make("turn-1"),
            checkpointTurnCount: 1,
            checkpointRef: CheckpointRef.make("ref-1"),
            status: "ready",
            files: [],
            assistantMessageId: MessageId.make("msg-2"),
            completedAt: "2026-04-01T02:00:00.000Z",
          },
          {
            turnId: TurnId.make("turn-2"),
            checkpointTurnCount: 2,
            checkpointRef: CheckpointRef.make("ref-2"),
            status: "ready",
            files: [],
            assistantMessageId: MessageId.make("msg-3"),
            completedAt: "2026-04-01T03:00:00.000Z",
          },
        ],
      };

      const result = applyThreadDetailEvent(threadWithData, {
        ...baseEventFields,
        sequence: 14,
        occurredAt: "2026-04-01T04:00:00.000Z",
        aggregateKind: "thread",
        aggregateId: ThreadId.make("thread-1"),
        type: "thread.reverted",
        payload: {
          threadId: ThreadId.make("thread-1"),
          turnCount: 1,
        },
      });

      expect(result.kind).toBe("updated");
      if (result.kind === "updated") {
        // turn-2 checkpoint is filtered out (turnCount 2 > revert target 1)
        expect(result.thread.checkpoints).toHaveLength(1);
        expect(result.thread.checkpoints[0]?.turnId).toBe("turn-1");
        // msg-3 (turn-2) is filtered, msg-1 (no turn) and msg-2 (turn-1) remain
        expect(result.thread.messages).toHaveLength(2);
        expect(result.thread.latestTurn?.turnId).toBe("turn-1");
      }
    });
  });

  describe("hidden Commander turns", () => {
    type ReducerEvent = Parameters<typeof applyThreadDetailEvent>[1];
    const at = (sequence: number, occurredAt: string) =>
      ({
        ...baseEventFields,
        sequence,
        occurredAt,
        aggregateKind: "thread",
        aggregateId: ThreadId.make("thread-1"),
      }) as const;

    function applyEvent(thread: OrchestrationThread, event: ReducerEvent): OrchestrationThread {
      const result = applyThreadDetailEvent(thread, event);
      if (result.kind !== "updated") {
        throw new Error(`expected an updated thread, got ${result.kind}`);
      }
      return result.thread;
    }

    // A Commander wake: a hidden user prompt, a turn start, and the turn's session running.
    function startHiddenWake(thread: OrchestrationThread): OrchestrationThread {
      let next = applyEvent(thread, {
        ...at(10, "2026-04-01T10:00:00.000Z"),
        type: "thread.message-sent",
        payload: {
          threadId: ThreadId.make("thread-1"),
          messageId: MessageId.make("msg-wake"),
          role: "user",
          text: "New messages are waiting in your hidden inbox.",
          hidden: true,
          turnId: null,
          streaming: false,
          createdAt: "2026-04-01T10:00:00.000Z",
          updatedAt: "2026-04-01T10:00:00.000Z",
        },
      });
      next = applyEvent(next, {
        ...at(11, "2026-04-01T10:00:01.000Z"),
        type: "thread.turn-start-requested",
        payload: {
          threadId: ThreadId.make("thread-1"),
          messageId: MessageId.make("msg-wake"),
          runtimeMode: "full-access",
          interactionMode: "default",
          createdAt: "2026-04-01T10:00:01.000Z",
        },
      });
      return applyEvent(next, runningSession(12, "2026-04-01T10:00:02.000Z", "turn-wake"));
    }

    function runningSession(sequence: number, occurredAt: string, turnId: string): ReducerEvent {
      return {
        ...at(sequence, occurredAt),
        type: "thread.session-set",
        payload: {
          threadId: ThreadId.make("thread-1"),
          session: {
            threadId: ThreadId.make("thread-1"),
            status: "running",
            providerName: "codex",
            runtimeMode: "full-access",
            activeTurnId: TurnId.make(turnId),
            lastError: null,
            updatedAt: occurredAt,
          },
        },
      };
    }

    function assistantReply(
      sequence: number,
      messageId: string,
      turnId: string,
      streaming: boolean,
      text: string,
    ): ReducerEvent {
      return {
        ...at(sequence, "2026-04-01T10:00:05.000Z"),
        type: "thread.message-sent",
        payload: {
          threadId: ThreadId.make("thread-1"),
          messageId: MessageId.make(messageId),
          role: "assistant",
          text,
          turnId: TurnId.make(turnId),
          streaming,
          createdAt: "2026-04-01T10:00:05.000Z",
          updatedAt: "2026-04-01T10:00:05.000Z",
        },
      };
    }

    it("hides the reply and the activities of a turn started by a hidden message", () => {
      let thread = startHiddenWake(baseThread);
      thread = applyEvent(thread, {
        ...at(13, "2026-04-01T10:00:03.000Z"),
        type: "thread.activity-appended",
        payload: {
          threadId: ThreadId.make("thread-1"),
          activity: {
            id: EventId.make("activity-wake"),
            tone: "tool",
            kind: "command",
            summary: "Checked the inbox",
            payload: {},
            turnId: TurnId.make("turn-wake"),
            createdAt: "2026-04-01T10:00:03.000Z",
          },
        },
      });
      thread = applyEvent(
        thread,
        assistantReply(14, "msg-wake-reply", "turn-wake", false, "Done."),
      );

      expect(thread.messages.find((m) => m.id === "msg-wake")).toMatchObject({ hidden: true });
      expect(thread.messages.find((m) => m.id === "msg-wake-reply")).toMatchObject({
        hidden: true,
        turnId: "turn-wake",
      });
      expect(thread.hiddenTurnIds).toEqual(["turn-wake"]);
      expect(thread.pendingTurnHidden).toBe(false);
      expect(thread.activities[0]?.turnId).toBe("turn-wake");
    });

    it("keeps a streamed reply of a hidden turn hidden from its first delta to the end", () => {
      let thread = startHiddenWake(baseThread);
      thread = applyEvent(thread, assistantReply(13, "msg-stream", "turn-wake", true, "Inbox "));
      thread = applyEvent(thread, assistantReply(14, "msg-stream", "turn-wake", true, "handled."));
      thread = applyEvent(thread, assistantReply(15, "msg-stream", "turn-wake", false, ""));

      expect(thread.messages.find((m) => m.id === "msg-stream")).toMatchObject({
        hidden: true,
        text: "Inbox handled.",
        streaming: false,
      });
    });

    it("leaves the replies of a visible turn visible after a hidden turn", () => {
      let thread = startHiddenWake(baseThread);
      thread = applyEvent(thread, {
        ...at(13, "2026-04-01T10:01:00.000Z"),
        type: "thread.message-sent",
        payload: {
          threadId: ThreadId.make("thread-1"),
          messageId: MessageId.make("msg-user"),
          role: "user",
          text: "Hello",
          turnId: null,
          streaming: false,
          createdAt: "2026-04-01T10:01:00.000Z",
          updatedAt: "2026-04-01T10:01:00.000Z",
        },
      });
      thread = applyEvent(thread, {
        ...at(14, "2026-04-01T10:01:01.000Z"),
        type: "thread.turn-start-requested",
        payload: {
          threadId: ThreadId.make("thread-1"),
          messageId: MessageId.make("msg-user"),
          runtimeMode: "full-access",
          interactionMode: "default",
          createdAt: "2026-04-01T10:01:01.000Z",
        },
      });
      thread = applyEvent(thread, runningSession(15, "2026-04-01T10:01:02.000Z", "turn-visible"));
      thread = applyEvent(
        thread,
        assistantReply(16, "msg-visible-reply", "turn-visible", false, "Hi."),
      );

      expect(thread.messages.find((m) => m.id === "msg-visible-reply")).not.toHaveProperty(
        "hidden",
      );
      expect(thread.hiddenTurnIds).toEqual(["turn-wake"]);
      expect(thread.pendingTurnHidden).toBe(false);
    });

    it("keeps a visible turn's reply visible when no hidden turn ran", () => {
      let thread = applyEvent(baseThread, {
        ...at(10, "2026-04-01T10:00:00.000Z"),
        type: "thread.turn-start-requested",
        payload: {
          threadId: ThreadId.make("thread-1"),
          messageId: MessageId.make("msg-user"),
          runtimeMode: "full-access",
          interactionMode: "default",
          createdAt: "2026-04-01T10:00:00.000Z",
        },
      });
      thread = applyEvent(thread, runningSession(11, "2026-04-01T10:00:01.000Z", "turn-1"));
      thread = applyEvent(thread, assistantReply(12, "msg-reply", "turn-1", false, "Done."));

      expect(thread.messages.find((m) => m.id === "msg-reply")).not.toHaveProperty("hidden");
      expect(thread.hiddenTurnIds).toBeUndefined();
    });

    it("binds a hidden turn start only once its session runs that turn", () => {
      let thread = applyEvent(baseThread, {
        ...at(10, "2026-04-01T10:00:00.000Z"),
        type: "thread.message-sent",
        payload: {
          threadId: ThreadId.make("thread-1"),
          messageId: MessageId.make("msg-wake"),
          role: "user",
          text: "New messages are waiting in your hidden inbox.",
          hidden: true,
          turnId: null,
          streaming: false,
          createdAt: "2026-04-01T10:00:00.000Z",
          updatedAt: "2026-04-01T10:00:00.000Z",
        },
      });
      thread = applyEvent(thread, {
        ...at(11, "2026-04-01T10:00:01.000Z"),
        type: "thread.turn-start-requested",
        payload: {
          threadId: ThreadId.make("thread-1"),
          messageId: MessageId.make("msg-wake"),
          runtimeMode: "full-access",
          interactionMode: "default",
          createdAt: "2026-04-01T10:00:01.000Z",
        },
      });
      thread = applyEvent(thread, {
        ...at(12, "2026-04-01T10:00:02.000Z"),
        type: "thread.session-set",
        payload: {
          threadId: ThreadId.make("thread-1"),
          session: {
            threadId: ThreadId.make("thread-1"),
            status: "starting",
            providerName: "codex",
            runtimeMode: "full-access",
            activeTurnId: null,
            lastError: null,
            updatedAt: "2026-04-01T10:00:02.000Z",
          },
        },
      });

      expect(thread.pendingTurnHidden).toBe(true);
      expect(thread.hiddenTurnIds).toBeUndefined();

      thread = applyEvent(thread, runningSession(13, "2026-04-01T10:00:03.000Z", "turn-wake"));

      expect(thread.pendingTurnHidden).toBe(false);
      expect(thread.hiddenTurnIds).toEqual(["turn-wake"]);
    });
  });

  describe("no-op events", () => {
    it("returns unchanged for approval-response-requested", () => {
      const result = applyThreadDetailEvent(baseThread, {
        ...baseEventFields,
        sequence: 15,
        occurredAt: "2026-04-01T13:00:00.000Z",
        aggregateKind: "thread",
        aggregateId: ThreadId.make("thread-1"),
        type: "thread.approval-response-requested",
        payload: {
          threadId: ThreadId.make("thread-1"),
          requestId: "req-1",
          decision: "approve",
          createdAt: "2026-04-01T13:00:00.000Z",
        },
      } as any);
      expect(result.kind).toBe("unchanged");
    });
  });
});
