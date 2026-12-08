/**
 * Continuity probe for hidden (Commander-internal) turns.
 *
 * What this covers: a hidden turn start keeps the same thread identity and
 * message identity as a visible turn, and only the chat flag changes. The
 * provider request still goes to the same thread, so its session binding and
 * resume cursor are unchanged.
 *
 * What this does NOT cover: the AGENTS.md two-turn probe across a provider or
 * server restart. That needs a live provider and is not in this file.
 */
import {
  CommandId,
  DEFAULT_PROVIDER_INTERACTION_MODE,
  EventId,
  MessageId,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  type OrchestrationCommand,
  type OrchestrationEvent,
} from "@sparky/contracts";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import { expect, it } from "@effect/vitest";

import { decideOrchestrationCommand } from "./decider.ts";
import { createEmptyReadModel, projectEvent } from "./projector.ts";

const now = "2026-01-01T00:00:00.000Z";
const threadId = ThreadId.make("thread-hidden-probe");

const seed = Effect.gen(function* () {
  const initial = createEmptyReadModel(now);
  const withProject = yield* projectEvent(initial, {
    sequence: 1,
    eventId: EventId.make("evt-project"),
    aggregateKind: "project",
    aggregateId: ProjectId.make("project-hidden-probe"),
    type: "project.created",
    occurredAt: now,
    commandId: CommandId.make("cmd-project"),
    causationEventId: null,
    correlationId: CommandId.make("cmd-project"),
    metadata: {},
    payload: {
      projectId: ProjectId.make("project-hidden-probe"),
      title: "Hidden probe",
      workspaceRoot: "/tmp/hidden-probe",
      defaultModelSelection: null,
      scripts: [],
      createdAt: now,
      updatedAt: now,
    },
  });
  return yield* projectEvent(withProject, {
    sequence: 2,
    eventId: EventId.make("evt-thread"),
    aggregateKind: "thread",
    aggregateId: threadId,
    type: "thread.created",
    occurredAt: now,
    commandId: CommandId.make("cmd-thread"),
    causationEventId: null,
    correlationId: CommandId.make("cmd-thread"),
    metadata: {},
    payload: {
      threadId,
      projectId: ProjectId.make("project-hidden-probe"),
      title: "Hidden probe thread",
      modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5-codex" },
      interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
      runtimeMode: "approval-required",
      branch: null,
      worktreePath: null,
      createdAt: now,
      updatedAt: now,
    },
  });
});

function turnStart(hidden: boolean | undefined): OrchestrationCommand {
  return {
    type: "thread.turn.start",
    commandId: CommandId.make(`cmd-turn-${hidden === true ? "hidden" : "visible"}`),
    threadId,
    message: {
      messageId: MessageId.make("msg-probe-1"),
      role: "user",
      text: "remember the code word is amber",
      attachments: [],
      ...(hidden === undefined ? {} : { hidden }),
    },
    runtimeMode: "approval-required",
    interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
    createdAt: now,
  } as OrchestrationCommand;
}

function eventsOf(result: OrchestrationEvent | ReadonlyArray<OrchestrationEvent> | unknown) {
  return (Array.isArray(result) ? result : [result]) as Array<{
    readonly type: string;
    readonly payload: Record<string, unknown>;
  }>;
}

it.layer(NodeServices.layer)("hidden Commander turns and threads", (it) => {
it.effect("a hidden turn marks its user message hidden and keeps thread and message identity", () =>
  Effect.gen(function* () {
    const readModel = yield* seed;
    const result = yield* decideOrchestrationCommand({ command: turnStart(true), readModel });
    const events = eventsOf(result);

    const userMessage = events.find((event) => event.type === "thread.message-sent");
    expect(userMessage?.payload).toMatchObject({ hidden: true, messageId: "msg-probe-1", threadId });

    // The provider request is still for the same thread and message, so its session binding is unchanged.
    const turnRequested = events.find((event) => event.type === "thread.turn-start-requested");
    expect(turnRequested?.payload).toMatchObject({ threadId, messageId: "msg-probe-1" });
  }),
);

it.effect("a visible turn carries no hidden flag", () =>
  Effect.gen(function* () {
    const readModel = yield* seed;
    const result = yield* decideOrchestrationCommand({ command: turnStart(undefined), readModel });
    const userMessage = eventsOf(result).find((event) => event.type === "thread.message-sent");
    expect(userMessage?.payload).not.toHaveProperty("hidden");
  }),
);

// Thread-level probe: a hidden background thread keeps its identity, and a
// visible thread is unchanged. The thread lists exclude hidden threads in the
// snapshot query (not run here; see the commit message).
it.effect("a hidden thread create keeps the thread identity and marks the thread hidden", () =>
  Effect.gen(function* () {
    const readModel = yield* seed;
    const backgroundThreadId = ThreadId.make("thread-background-probe");
    const result = yield* decideOrchestrationCommand({
      command: {
        type: "thread.create",
        commandId: CommandId.make("cmd-background-create"),
        threadId: backgroundThreadId,
        projectId: ProjectId.make("project-hidden-probe"),
        title: "Background probe",
        modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5-codex" },
        runtimeMode: "approval-required",
        interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
        branch: null,
        worktreePath: null,
        createdAt: now,
        hidden: true,
      } as OrchestrationCommand,
      readModel,
    });
    const created = eventsOf(result).find((event) => event.type === "thread.created");
    expect(created?.payload).toMatchObject({ threadId: backgroundThreadId, hidden: true });
  }),
);

it.effect("a visible thread create carries no hidden flag", () =>
  Effect.gen(function* () {
    const readModel = yield* seed;
    const result = yield* decideOrchestrationCommand({
      command: {
        type: "thread.create",
        commandId: CommandId.make("cmd-visible-create"),
        threadId: ThreadId.make("thread-visible-probe"),
        projectId: ProjectId.make("project-hidden-probe"),
        title: "Visible probe",
        modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5-codex" },
        runtimeMode: "approval-required",
        interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
        branch: null,
        worktreePath: null,
        createdAt: now,
      } as OrchestrationCommand,
      readModel,
    });
    const created = eventsOf(result).find((event) => event.type === "thread.created");
    expect(created?.payload).not.toHaveProperty("hidden");
  }),
);
});
