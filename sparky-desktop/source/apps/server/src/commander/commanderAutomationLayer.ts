// @effect-diagnostics nodeBuiltinImport:off globalDate:off
// The sync `now` port for the promise-based automation reads the wall clock; it is injectable.
/**
 * Server composition root for Commander automation.
 *
 * Builds `makeCommanderAutomation` from the server's services and starts it
 * over the orchestration domain event stream. The output judge resolves the
 * Commander's own model and workspace from the read model at each check, and
 * the Sparky binary path from server settings, the same way the Sparky driver
 * does.
 *
 * Known limit: the judge's Sparky runs use the server's process environment,
 * not the instance's extra environment variables.
 *
 * @module commander/commanderAutomationLayer
 */
import * as NodeCrypto from "node:crypto";
import * as NodePath from "node:path";

import {
  DEFAULT_PROVIDER_INTERACTION_MODE,
  type ModelSelection,
  type OrchestrationCommand,
  type ThreadId,
} from "@sparky/contracts";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/unstable/sql/SqlClient";

import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import {
  enqueueAgentInboxMessage,
  forgetQueuedMessages,
  takeQueuedMessage,
} from "../persistence/AgentInbox.ts";
import { ServerSettingsService } from "../serverSettings.ts";
import { OrchestrationEngineService } from "../orchestration/Services/OrchestrationEngine.ts";
import { ProjectionSnapshotQuery } from "../orchestration/Services/ProjectionSnapshotQuery.ts";
import { CommanderStoreService, layer as commanderStoreLayer } from "./commanderService.ts";
import { makeCommanderAutomation, startCommanderAutomation } from "./commanderAutomation.ts";
import { makeCommanderRunPrompt } from "./commanderPromptBinding.ts";
import { registerCommanderLifecycleHooks } from "./commanderStore.ts";
import { makeCommanderRecommandHandler, registerCommanderRecommand } from "./commanderRecommand.ts";
import { makeFinishedTagReporter } from "./finishedTag.ts";
import { addHiddenThreadCreatedListener } from "./hiddenThreadCreated.ts";
import { makeOutputJudge } from "./outputJudge.ts";
import type { CommanderJudge } from "./commanderAutomation.ts";
import { resolveSparkyBinaryPath } from "./sparkyBinaryPath.ts";
import { createTriggerStore } from "./triggerStore.ts";

/** Raised when a Commander thread or its project cannot be read from the read model. */
export class CommanderAutomationLookupError extends Schema.TaggedErrorClass<CommanderAutomationLookupError>()(
  "CommanderAutomationLookupError",
  { commanderId: Schema.String, message: Schema.String },
) {}

export const commanderAutomationProgram = Effect.gen(function* () {
  const engine = yield* OrchestrationEngineService;
  const snapshots = yield* ProjectionSnapshotQuery;
  const serverSettings = yield* ServerSettingsService;
  const serverConfig = yield* ServerConfig.ServerConfig;
  const commanderStore = yield* CommanderStoreService;
  const serverEnvironment = yield* ServerEnvironment.ServerEnvironment;
  const sql = yield* SqlClient.SqlClient;
  const triggers = createTriggerStore({
    rootDir: NodePath.join(serverConfig.stateDir, "commanders"),
  });
  const nowIso = (): string => new Date().toISOString();

  // A Commander starts its agents as hidden threads. Record each one as a background thread
  // of that Commander, so it is tagged when it finishes a turn and so un-command can clean it up.
  addHiddenThreadCreatedListener(async ({ threadId, creatorThreadId }) => {
    const records = await commanderStore.list();
    const creatorIsCommander = records.some(
      (record) => record.threadId === creatorThreadId && record.active,
    );
    if (creatorIsCommander) {
      await triggers.registerBackgroundThread(threadId, creatorThreadId);
    }
  });

  // Posts "Thread <id> finished" to the Commander's hidden inbox at the end of each
  // background turn, so a finish is not lost when the agent never messages back.
  const finishedTag = makeFinishedTagReporter({
    ownerOf: (threadId) => triggers.backgroundOwner(threadId),
    enqueue: async ({ commanderId, threadId, text }) => {
      await Effect.runPromise(
        Effect.gen(function* () {
          const environmentId = yield* serverEnvironment.getEnvironmentId;
          yield* enqueueAgentInboxMessage({
            recipientThreadId: commanderId,
            inboxId: NodeCrypto.randomUUID(),
            sourceThreadId: threadId,
            sourceEnvironmentId: String(environmentId),
            message: text,
            createdAt: nowIso(),
          });
        }).pipe(Effect.provideService(SqlClient.SqlClient, sql)),
      );
    },
    takeQueuedMessage,
    forgetQueuedMessages,
    onError: (cause) => {
      void Effect.runPromise(
        Effect.logWarning("commander finished tag failed", {
          cause: cause instanceof Error ? cause.message : String(cause),
        }),
      );
    },
  });

  /** Model and workspace of one Commander, read from the live read model. */
  const lookupCommander = (commanderId: string) =>
    snapshots.getSnapshot().pipe(
      Effect.flatMap((readModel) => {
        const thread = readModel.threads.find((entry) => entry.id === commanderId);
        if (!thread) {
          return Effect.fail(
            new CommanderAutomationLookupError({
              commanderId,
              message: `Commander thread ${commanderId} was not found.`,
            }),
          );
        }
        const project = readModel.projects.find((entry) => entry.id === thread.projectId);
        if (!project) {
          return Effect.fail(
            new CommanderAutomationLookupError({
              commanderId,
              message: `Project for Commander ${commanderId} was not found.`,
            }),
          );
        }
        return Effect.succeed({
          projectId: thread.projectId,
          runtimeMode: thread.runtimeMode,
          modelSelection: thread.modelSelection as ModelSelection,
          cwd: project.workspaceRoot,
        });
      }),
    );

  /**
   * Judge for one Commander. Each check reads that Commander's model, so a
   * Commander that changes its model uses the new one on its next check.
   */
  const judgeFor = (commanderId: string): CommanderJudge => async (input) => {
    const { modelSelection, cwd } = await Effect.runPromise(lookupCommander(commanderId));
    const settings = await Effect.runPromise(serverSettings.getSettings);
    const instanceConfig = settings.providerInstances[modelSelection.instanceId]?.config;
    const binaryPath = resolveSparkyBinaryPath({
      instanceConfig,
      environment: process.env,
    });
    const runPrompt = makeCommanderRunPrompt({
      modelSelection,
      cwd,
      binaryPath,
      environment: process.env,
    });
    return makeOutputJudge(runPrompt)(input);
  };

  const dispatch = (command: OrchestrationCommand) => Effect.runPromise(engine.dispatch(command));

  const automation = makeCommanderAutomation({
    triggers,
    activityLog: {
      appendActivity: (commanderId, entry) => commanderStore.appendActivity(commanderId, entry),
    },
    dispatch,
    judgeFor,
    commanderThread: async (commanderId) => {
      const { projectId, runtimeMode, modelSelection } = await Effect.runPromise(
        lookupCommander(commanderId),
      );
      return { projectId, runtimeMode, modelSelection };
    },
    isActiveCommander: async (commanderId) => {
      const record = await commanderStore.get(commanderId);
      return record?.active ?? false;
    },
    readAgent: async (threadId) => {
      // Background threads are hidden, and the snapshot's thread list leaves hidden threads out.
      // Read the shell by id, which includes them.
      const shell = await Effect.runPromise(snapshots.getThreadShellById(threadId as ThreadId));
      if (Option.isNone(shell)) return null;
      return {
        sessionStatus: shell.value.session?.status ?? null,
        lastError: shell.value.session?.lastError ?? null,
      };
    },
    newId: () => NodeCrypto.randomUUID(),
    now: () => new Date().toISOString(),
  });

  // Re-command: regenerate a Commander thread with a summary (commanderRecommand.ts).
  registerCommanderRecommand(
    makeCommanderRecommandHandler({
      readThread: async (threadId) => {
        const readModel = await Effect.runPromise(snapshots.getSnapshot());
        const thread = readModel.threads.find((entry) => entry.id === threadId);
        if (!thread) return null;
        return {
          title: thread.title,
          projectId: thread.projectId,
          runtimeMode: thread.runtimeMode,
          modelSelection: thread.modelSelection as ModelSelection,
          branch: thread.branch,
          worktreePath: thread.worktreePath,
          messages: thread.messages,
        };
      },
      isActive: async (threadId) => (await commanderStore.get(threadId))?.active === true,
      ask: (commanderId, text) => automation.askCommander(commanderId, text),
      createThread: async (input) => {
        await dispatch({
          type: "thread.create",
          commandId: NodeCrypto.randomUUID(),
          threadId: input.threadId,
          projectId: input.projectId,
          title: input.title,
          modelSelection: input.modelSelection,
          runtimeMode: input.runtimeMode,
          interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
          branch: input.branch,
          worktreePath: input.worktreePath,
          createdAt: new Date().toISOString(),
        } as OrchestrationCommand);
      },
      handOver: (fromThreadId, toThreadId) =>
        commanderStore.regenerate({ fromThreadId, toThreadId }),
      moveTriggers: async (fromThreadId, toThreadId) => {
        // Agent reports are held while the trigger file is written. On success they and the
        // watches go to the new Commander; if the write fails, everything stays with the old one.
        automation.beginWatchTransfer(fromThreadId);
        try {
          await triggers.moveCommander(fromThreadId, toThreadId);
        } catch (cause) {
          automation.endWatchTransfer(fromThreadId, null);
          throw cause;
        }
        automation.endWatchTransfer(fromThreadId, toThreadId);
      },
      undoHandOver: (fromThreadId, toThreadId) =>
        commanderStore.undoRegenerate({ fromThreadId, toThreadId }),
      newId: () => NodeCrypto.randomUUID(),
      now: () => new Date().toISOString(),
    }),
  );

  yield* startCommanderAutomation({
    automation,
    // The finished tag runs before the automation sees each event, in the same order.
    events: engine.streamDomainEvents.pipe(
      Stream.mapEffect((event) =>
        Effect.promise(() => finishedTag.handleOrchestrationEvent(event)).pipe(
          Effect.map(() => event),
        ),
      ),
    ),
    registerHooks: registerCommanderLifecycleHooks,
    onError: (cause, event) => {
      void Effect.runPromise(
        Effect.logWarning("commander automation failed to process an event", {
          eventType: event.type,
          cause: cause instanceof Error ? cause.message : String(cause),
        }),
      );
    },
  });
});

/**
 * Starts Commander automation when the server layer is built. It needs the
 * same services as the orchestration reactors. The Commander store is merged
 * upward, so the WebSocket layer can use CommanderStoreService.
 */
// A failure while starting automation is logged and never fails the server
// layer, so the app still starts without Commander automation.
export const CommanderAutomationLive = Layer.effectDiscard(
  commanderAutomationProgram.pipe(
    Effect.catchCause((cause) =>
      Effect.logError("Commander automation did not start", { cause: Cause.pretty(cause) }),
    ),
  ),
).pipe(Layer.provideMerge(commanderStoreLayer));
