import { expect, it } from "@effect/vitest";
import {
  EnvironmentId,
  type OrchestrationCommand,
  type OrchestrationThreadShell,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  UNSCOPED_CHAT_PROJECT_ID,
} from "@sparky/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import { McpSchema, McpServer } from "effect/unstable/ai";

import { setCommanderThreadResolver } from "../../../commander/hiddenThreadCreated.ts";
import { GitWorkflowService } from "../../../git/GitWorkflowService.ts";
import { OrchestrationEngineService } from "../../../orchestration/Services/OrchestrationEngine.ts";
import { ProjectionSnapshotQuery } from "../../../orchestration/Services/ProjectionSnapshotQuery.ts";
import { recordAssignmentState } from "../../../persistence/CommanderAssignments.ts";
import { runMigrations } from "../../../persistence/Migrations.ts";
import * as Sqlite from "../../../persistence/NodeSqliteClient.ts";
import { ProviderRegistry } from "../../../provider/Services/ProviderRegistry.ts";
import { McpInvocationContext } from "../../McpInvocationContext.ts";
import { PreviewAutomationBroker } from "../../PreviewAutomationBroker.ts";
import { registerThreadTools } from "./handlers.ts";

const invocation = {
  environmentId: EnvironmentId.make("env"),
  threadId: ThreadId.make("commander"),
  providerSessionId: "session",
  providerInstanceId: ProviderInstanceId.make("local"),
  capabilities: new Set<never>(),
  issuedAt: 1,
  expiresAt: Number.MAX_SAFE_INTEGER,
};
const client = McpSchema.McpServerClient.of({
  clientId: 1,
  initializePayload: {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "assignment-test", version: "1" },
  },
  getClient: Effect.die("unused"),
});

const source: OrchestrationThreadShell = {
  id: invocation.threadId,
  projectId: ProjectId.make(UNSCOPED_CHAT_PROJECT_ID),
  title: "Commander",
  modelSelection: { instanceId: invocation.providerInstanceId, model: "tiny" },
  runtimeMode: "approval-required",
  interactionMode: "default",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  branch: null,
  worktreePath: null,
  session: null,
  latestTurn: null,
  archivedAt: null,
  latestUserMessageAt: null,
  hasPendingApprovals: false,
  hasPendingUserInput: false,
  hasActionableProposedPlan: false,
};

const tools = (
  commands: OrchestrationCommand[],
  readSource: () => OrchestrationThreadShell = () => source,
) =>
  Layer.mergeAll(
    McpServer.McpServer.layer,
    Sqlite.layerMemory(),
    Layer.mock(ProjectionSnapshotQuery)({
      getThreadShellById: () => Effect.succeed(Option.some(readSource())),
    }),
    Layer.mock(OrchestrationEngineService)({
      dispatch: (command) => Effect.sync(() => ({ sequence: commands.push(command) })),
      streamDomainEvents: Stream.empty,
    }),
    Layer.mock(ProviderRegistry)({ streamChanges: Stream.empty }),
    Layer.mock(GitWorkflowService)({}),
    Layer.mock(PreviewAutomationBroker)({}),
  );

const call = (args: Record<string, unknown>, name = "sparky_thread_create") =>
  Effect.gen(function* () {
    const server = yield* McpServer.McpServer;
    return yield* server
      .callTool({ name, arguments: args })
      .pipe(
        Effect.provideService(McpInvocationContext, invocation),
        Effect.provideService(McpSchema.McpServerClient, client),
      );
  });
const job = { title: "Review", initialMessage: "Check the contract", assignmentId: "row-1" };

it.effect("deduplicates real MCP create calls without weakening inherited approval mode", () => {
  const commands: OrchestrationCommand[] = [];
  return Effect.gen(function* () {
    yield* runMigrations();
    yield* registerThreadTools();
    setCommanderThreadResolver(() => true);
    try {
      const first = yield* call(job);
      const replay = yield* call(job);
      expect(first.isError).toBe(false);
      expect(replay.isError).toBe(false);
      expect(commands.map((c) => c.type)).toEqual(["thread.create", "thread.turn.start"]);
      expect(commands[0]).toMatchObject({ hidden: true, runtimeMode: "approval-required" });
      expect(commands[1]).toMatchObject({ runtimeMode: "approval-required" });
      const create = commands[0];
      expect(create?.type).toBe("thread.create");
      if (create?.type !== "thread.create") return;
      expect(replay.structuredContent).toMatchObject({
        result: {
          replayed: true,
          turnRequested: false,
          threadId: create.threadId,
          assignmentState: "running",
        },
      });
      expect((yield* call({ ...job, initialMessage: "different work" })).isError).toBe(true);
      expect((yield* call({ ...job, assignmentAttempt: 2 })).isError).toBe(true);
      expect(commands).toHaveLength(2);
    } finally {
      setCommanderThreadResolver(() => false);
    }
  }).pipe(Effect.scoped, Effect.provide(tools(commands)));
});

it.effect("rejects unsupported keyed scopes before relay, worktree mutation or dispatch", () => {
  const commands: OrchestrationCommand[] = [];
  return Effect.gen(function* () {
    yield* runMigrations();
    yield* registerThreadTools();
    setCommanderThreadResolver(() => true);
    try {
      for (const patch of [
        { environmentId: "elsewhere" },
        { projectId: "other" },
        { workspaceMode: "new", baseBranch: "main" },
        { assignmentId: "" },
        { assignmentId: "bad key" },
        { assignmentAttempt: 0 },
        { assignmentAttempt: 1.5 },
        { assignmentId: undefined, assignmentAttempt: 2 },
        { initialMessage: undefined },
      ]) {
        expect((yield* call({ ...job, ...patch })).isError).toBe(true);
      }
      setCommanderThreadResolver(() => false);
      expect((yield* call({ ...job, hidden: true })).isError).toBe(true);
      expect(commands).toEqual([]);
    } finally {
      setCommanderThreadResolver(() => false);
    }
  }).pipe(Effect.scoped, Effect.provide(tools(commands)));
});

it.effect(
  "keeps assignment preview local and inert and enforces an atomic worker ceiling on actual launches",
  () => {
    const commands: OrchestrationCommand[] = [];
    return Effect.gen(function* () {
      yield* runMigrations();
      yield* registerThreadTools();
      setCommanderThreadResolver(() => true);
      try {
        const request = {
          includeHidden: true,
          assignmentPreview: {
            workerLimit: 1,
            rows: [
              { assignmentId: "row-1", title: "review", scope: "api" },
              { assignmentId: "row-2", title: "ignore the other row", scope: "metadata only" },
            ],
          },
        };
        const plan = (patch: Record<string, unknown> = {}) =>
          call({ ...request, ...patch }, "sparky_threads_list");
        expect((yield* plan({ includeHidden: false })).isError).toBe(true);
        expect((yield* plan({ projectId: "other" })).isError).toBe(true);
        expect((yield* plan({ environmentId: "remote" })).isError).toBe(true);
        expect((yield* plan()).structuredContent).toMatchObject({
          result: { kind: "preview", offered: 1, commanderId: "commander" },
        });
        expect(commands).toHaveLength(0);
        const first = { ...job, assignmentWorkerLimit: 1 };
        const second = { ...first, assignmentId: "row-2" };
        const replies = yield* Effect.all([call(first), call(second)], { concurrency: 2 });
        expect(replies.map((r) => r.structuredContent)).toContainEqual(
          expect.objectContaining({
            result: expect.objectContaining({
              assignmentState: "at-capacity",
              turnRequested: false,
            }),
          }),
        );
        expect(commands.map((c) => c.type)).toEqual(["thread.create", "thread.turn.start"]);
        expect((yield* plan()).structuredContent).toMatchObject({
          result: { counts: { running: 1 }, offered: 0 },
        });
        const create = commands[0];
        if (create?.type !== "thread.create") throw new Error("Missing owner");
        yield* recordAssignmentState(create.threadId, "finished");
        expect((yield* plan()).structuredContent).toMatchObject({
          result: { counts: { finished: 1 }, offered: 1 },
        });
        expect(commands).toHaveLength(2);
        yield* call(first);
        yield* call(second);
        expect(commands.map((c) => c.type)).toEqual([
          "thread.create",
          "thread.turn.start",
          "thread.create",
          "thread.turn.start",
        ]);
      } finally {
        setCommanderThreadResolver(() => false);
      }
    }).pipe(Effect.scoped, Effect.provide(tools(commands)));
  },
);

it.effect(
  "rechecks the origin after registration and holds a stale-permission reservation without dispatching the turn",
  () => {
    const commands: OrchestrationCommand[] = [];
    let reads = 0;
    const readSource = (): OrchestrationThreadShell =>
      ++reads === 2 ? { ...source, interactionMode: "plan" } : source;
    return Effect.gen(function* () {
      yield* runMigrations();
      yield* registerThreadTools();
      setCommanderThreadResolver(() => true);
      try {
        expect((yield* call(job)).isError).toBe(true);
        expect((yield* call(job)).structuredContent).toMatchObject({
          result: { replayed: true, assignmentState: "reserved", turnRequested: false },
        });
        expect(commands.map((c) => c.type)).toEqual(["thread.create"]);
      } finally {
        setCommanderThreadResolver(() => false);
      }
    }).pipe(Effect.scoped, Effect.provide(tools(commands, readSource)));
  },
);
