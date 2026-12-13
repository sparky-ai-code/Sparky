// @effect-diagnostics nodeBuiltinImport:off globalDate:off
import * as NodePath from "node:path";

import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { CommanderError } from "@sparky/contracts";

import * as ServerConfig from "../config.ts";
import {
  type CommanderGroupStore,
  createCommanderGroupStore,
} from "./commanderGroupStore.ts";
import {
  type CommanderGroupTranscript,
  getCommanderGroupTranscript,
} from "./commanderGroupTranscript.ts";
import {
  addCommanderAutomationListener,
  type CommanderStore,
  createCommanderStore,
} from "./commanderStore.ts";
import { makeCommanderTurnMemoryReader, registerCommanderTurnMemory } from "./commanderTurnMemory.ts";
import { createMemoryScheduleManager, systemTimers } from "./memoryScheduleManager.ts";

export class CommanderStoreService extends Context.Service<
  CommanderStoreService,
  CommanderStore
>()("t3/commander/commanderService/CommanderStoreService") {}

export class CommanderGroupStoreService extends Context.Service<
  CommanderGroupStoreService,
  CommanderGroupStore
>()("t3/commander/commanderService/CommanderGroupStoreService") {}

export class CommanderGroupTranscriptService extends Context.Service<
  CommanderGroupTranscriptService,
  CommanderGroupTranscript
>()("t3/commander/commanderService/CommanderGroupTranscriptService") {}

/** Wrap a store call so every failure reaches the client as a typed CommanderError. */
export function commanderCall<A>(
  operation: string,
  run: () => Promise<A>,
): Effect.Effect<A, CommanderError> {
  return Effect.tryPromise({
    try: run,
    catch: (cause) =>
      Schema.is(CommanderError)(cause)
        ? cause
        : new CommanderError({
            operation,
            reason: "storage",
            message: cause instanceof Error ? cause.message : String(cause),
          }),
  });
}

export const layer = Layer.effect(
  CommanderStoreService,
  Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    const rootDir = NodePath.join(config.stateDir, "commanders");
    const store = createCommanderStore({ rootDir });

    // Memory schedules: one 05:00 run per Commander, tied to promote, un-command, and delete.
    const schedules = createMemoryScheduleManager({
      rootDir,
      reorganize: (threadId) => store.reorganizeMemory(threadId),
      now: () => new Date(),
      timers: systemTimers,
      onProblem: (threadId, problem) =>
        Effect.runFork(
          Effect.logWarning(`Commander memory schedule (${threadId}): ${problem.message}`),
        ),
    });
    addCommanderAutomationListener(schedules.listener);
    // Each turn of an active Commander reads its memory file first.
    registerCommanderTurnMemory(makeCommanderTurnMemoryReader(store));
    // Resume schedules after a restart in the background. Server readiness never
    // waits on this, and a failure here must not stop the server from starting.
    void store
      .list()
      .then((records) => schedules.startActive(records.map((record) => record.threadId)))
      .catch(() => undefined);
    return store;
  }),
);

/**
 * Commander groups live in their own file under the same folder. Deleting a
 * Commander also removes it from every group, so no group keeps a dangling id.
 */
const groupTranscriptLayer = Layer.effect(
  CommanderGroupTranscriptService,
  Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    return getCommanderGroupTranscript({
      rootDir: NodePath.join(config.stateDir, "commanders"),
    });
  }),
);

const groupStoreLayer = Layer.effect(
  CommanderGroupStoreService,
  Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    const groups = createCommanderGroupStore({
      rootDir: NodePath.join(config.stateDir, "commanders"),
    });
    addCommanderAutomationListener({
      deleteAutomationState: (threadId) =>
        groups.removeCommanderFromAllGroups(threadId).then(() => undefined),
    });
    return groups;
  }),
);

/** Group store and group transcript, both reading the commanders folder. */
export const groupLayer = Layer.mergeAll(groupStoreLayer, groupTranscriptLayer);
