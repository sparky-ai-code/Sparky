// @effect-diagnostics nodeBuiltinImport:off
import * as NodePath from "node:path";

import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { CommanderError } from "@sparky/contracts";

import * as ServerConfig from "../config.ts";
import { type CommanderStore, createCommanderStore } from "./commanderStore.ts";

export class CommanderStoreService extends Context.Service<
  CommanderStoreService,
  CommanderStore
>()("t3/commander/CommanderStoreService") {}

/** Wrap a store call so every failure reaches the client as a typed CommanderError. */
export function commanderCall<A>(
  operation: string,
  run: () => Promise<A>,
): Effect.Effect<A, CommanderError> {
  return Effect.tryPromise({
    try: run,
    catch: (cause) =>
      cause instanceof CommanderError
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
    return createCommanderStore({ rootDir: NodePath.join(config.stateDir, "commanders") });
  }),
);
