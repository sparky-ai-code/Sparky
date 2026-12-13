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
import * as SqlClient from "effect/unstable/sql/SqlClient";

import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import {
  countAgentInboxMessages,
  enqueueAgentInboxMessage,
  onAgentInboxEnqueued,
} from "../persistence/AgentInbox.ts";
import { ServerSettingsService } from "../serverSettings.ts";
import { OrchestrationEngineService } from "../orchestration/Services/OrchestrationEngine.ts";
import { ProjectionSnapshotQuery } from "../orchestration/Services/ProjectionSnapshotQuery.ts";
import { CommanderStoreService, layer as commanderStoreLayer } from "./commanderService.ts";
import { makeCommanderAutomation, startCommanderAutomation } from "./commanderAutomation.ts";
import { makeCommanderRunPrompt } from "./commanderPromptBinding.ts";
import { registerCommanderLifecycleHooks } from "./commanderStore.ts";
import { makeCommanderRecommandHandler, registerCommanderRecommand } from "./commanderRecommand.ts";
import { createCommanderGroupStore } from "./commanderGroupStore.ts";
import { makeCommanderGroupRouter, registerCommanderGroupRouter } from "./commanderGroupRouter.ts";
import { getCommanderGroupTranscript } from "./commanderGroupTranscript.ts";
import { publishCommanderGroupEvent } from "./commanderGroupEventStream.ts";
import { makeFinishedTagReporter } from "./finishedTag.ts";
import {
  addHiddenThreadCreatedListener,
  isCommanderThread,
  setCommanderThreadResolver,
} from "./hiddenThreadCreated.ts";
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
    if (await isCommanderThread(creatorThreadId)) {
      await triggers.registerBackgroundThread(threadId, creatorThreadId);
    }
  });
  // Lets the threads toolkit tell a Commander's hidden-thread request apart from any other agent's.
  setCommanderThreadResolver(async (threadId) => {
    const records = await commanderStore.list();
    return records.some((record) => record.threadId === threadId && record.active);
  });

  // Writes one entry to a Commander's hidden inbox. The automation wakes the Commander
  // after this; `onAgentInboxEnqueued` below covers the other writers.
  const enqueueInbox = ({ commanderId, threadId, text }: { commanderId: string; threadId: string; text: string }) =>
    Effect.runPromise(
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
      appendActivity: async (commanderId, entry) => {
        // The inbox runner also reports wakes for ordinary threads. Only a Commander has an activity log,
        // and writing one for any other thread would create a Commander folder for it.
        if (!(await commanderStore.get(commanderId))) return undefined;
        return commanderStore.appendActivity(commanderId, entry);
      },
    },
    dispatch,
    judgeFor,
    commanderThread: async (commanderId) => {
      const { projectId, runtimeMode, modelSelection } = await Effect.runPromise(
        lookupCommander(commanderId),
      );
      return { projectId, runtimeMode, modelSelection };
    },
    agentInbox: {
      enqueue: enqueueInbox,
      pendingCount: (commanderId) =>
        Effect.runPromise(
          countAgentInboxMessages(commanderId).pipe(Effect.provideService(SqlClient.SqlClient, sql)),
        ),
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

  // Any inbox writer (agent messages, steers, the relay) wakes an idle recipient: a Commander, or any
  // other thread that `sparky_thread_message` reached. The gate itself decides whether to start now or
  // after the running turn. Unknown recipients are skipped.
  onAgentInboxEnqueued(({ recipientThreadId }) => {
    void (async () => {
      const recipient = await Effect.runPromise(snapshots.getThreadShellById(recipientThreadId as ThreadId));
      if (Option.isSome(recipient)) {
        automation.wakeCommander(recipientThreadId);
      }
    })().catch(() => undefined);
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

  // Commander groups: a user message goes to every member it clearly relates to (commanderGroupRouter.ts).
  // The groups file is read here, and only read, so this second store instance never writes it.
  const groupsRootDir = NodePath.join(serverConfig.stateDir, "commanders");
  const groupStore = createCommanderGroupStore({ rootDir: groupsRootDir });
  const groupTranscript = getCommanderGroupTranscript({ rootDir: groupsRootDir });
  registerCommanderGroupRouter(
    makeCommanderGroupRouter({
      membersOf: async (groupId) => {
        const groups = await groupStore.list();
        return groups.find((group) => group.id === groupId)?.commanderIds ?? null;
      },
      focusOf: async (commanderId) => {
        if (!(await commanderStore.get(commanderId))?.active) return null;
        const readModel = await Effect.runPromise(snapshots.getSnapshot());
        const thread = readModel.threads.find((entry) => entry.id === commanderId);
        if (!thread) return null;
        return { name: thread.title, title: thread.title };
      },
      appendEvent: async (event) => {
        await groupTranscript.append(event);
        publishCommanderGroupEvent(event);
      },
      ask: (commanderId, text) => automation.askCommander(commanderId, text),
      newId: () => NodeCrypto.randomUUID(),
      now: () => new Date().toISOString(),
    }),
  );

  yield* startCommanderAutomation({
    automation,
    events: engine.streamDomainEvents,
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
