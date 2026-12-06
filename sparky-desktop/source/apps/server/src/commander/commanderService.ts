// @effect-diagnostics nodeBuiltinImport:off globalDate:off
import * as NodePath from "node:path";

import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { CommanderError } from "@sparky/contracts";

import * as ServerConfig from "../config.ts";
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
