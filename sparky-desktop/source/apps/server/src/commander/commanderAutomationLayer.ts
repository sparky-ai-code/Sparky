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

import type { ModelSelection } from "@sparky/contracts";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import * as ServerConfig from "../config.ts";
import { ServerSettingsService } from "../serverSettings.ts";
import { OrchestrationEngineService } from "../orchestration/Services/OrchestrationEngine.ts";
import { ProjectionSnapshotQuery } from "../orchestration/Services/ProjectionSnapshotQuery.ts";
import { CommanderStoreService, layer as commanderStoreLayer } from "./commanderService.ts";
import { makeCommanderAutomation, startCommanderAutomation } from "./commanderAutomation.ts";
import { makeCommanderRunPrompt } from "./commanderPromptBinding.ts";
import { registerCommanderLifecycleHooks } from "./commanderStore.ts";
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

  const automation = makeCommanderAutomation({
    triggers: createTriggerStore({ rootDir: NodePath.join(serverConfig.stateDir, "commanders") }),
    activityLog: {
      appendActivity: (commanderId, entry) => commanderStore.appendActivity(commanderId, entry),
    },
    dispatch: (command) => Effect.runPromise(engine.dispatch(command)),
    judgeFor,
    commanderThread: async (commanderId) => {
      const { projectId, runtimeMode, modelSelection } = await Effect.runPromise(
        lookupCommander(commanderId),
      );
      return { projectId, runtimeMode, modelSelection };
    },
    newId: () => NodeCrypto.randomUUID(),
    now: () => new Date().toISOString(),
  });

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
