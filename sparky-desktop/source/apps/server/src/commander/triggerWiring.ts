/**
 * Connects the trigger engine to a stream of orchestration events and registers
 * its lifecycle hooks with the Commander store.
 *
 * The loop never dies from one bad event: each event is handled in its own
 * try/catch, and a failure is reported through `onError` and the loop continues.
 *
 * @module commander/triggerWiring
 */
import type { OrchestrationEvent } from "@sparky/contracts";

import type { CommanderLifecycleHooks } from "./commanderStore.ts";
import type { TriggerEngine } from "./triggerEngine.ts";

export interface TriggerWiringInput {
  readonly engine: TriggerEngine;
  /** Source of orchestration events, for example the domain event stream. */
  readonly events: AsyncIterable<OrchestrationEvent>;
  /** Registers lifecycle hooks, normally `registerCommanderLifecycleHooks` from commanderStore. */
  readonly registerHooks: (hooks: Partial<CommanderLifecycleHooks>) => void;
  readonly onError: (cause: unknown, event: OrchestrationEvent) => void;
}

/**
 * Register the engine's hooks and consume events until the stream ends.
 * Resolves when the stream ends. Callers normally run this without awaiting it.
 */
export async function runTriggerWiring(input: TriggerWiringInput): Promise<void> {
  input.registerHooks(input.engine.hooks);
  for await (const event of input.events) {
    try {
      await input.engine.handleOrchestrationEvent(event);
    } catch (cause) {
      input.onError(cause, event);
    }
  }
}
