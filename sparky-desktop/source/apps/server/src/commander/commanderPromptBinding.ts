/**
 * Binds the output judge's `runPrompt` port to the Commander's own model.
 *
 * LIMITATION (follow-up, needs the user's approval): only Sparky models can be
 * used today. The one-shot primitive, `runSparkyTextGeneration`, lives in the
 * Sparky adapter. The provider text-generation interface has no generic prompt
 * method, and adding one would change the provider interface and
 * TextGeneration.ts. Until that is approved, a Commander on any other provider
 * fails loudly with a clear error. The judge then records an errored
 * escalation in chat. It never passes an output silently.
 *
 * @module commander/commanderPromptBinding
 */
import type { ModelSelection } from "@sparky/contracts";
import * as Effect from "effect/Effect";

import { resolveSparkyTextGenerationRuntimeOptions } from "../provider/Drivers/SparkyDriver.ts";
import { runSparkyTextGeneration } from "../provider/Layers/SparkyAdapter.ts";
import type { RunPrompt } from "./outputJudge.ts";

export const SPARKY_INSTANCE_ID = "sparky";

export interface CommanderPromptBindingInput {
  /** The Commander thread's own model selection. */
  readonly modelSelection: ModelSelection;
  /** Working directory for the one-shot run. */
  readonly cwd: string;
  /** Path to the Sparky binary, from the provider instance settings. */
  readonly binaryPath: string;
  readonly environment: NodeJS.ProcessEnv;
}

/**
 * Returns a `RunPrompt` that sends one prompt on the Commander's model.
 * For a non-Sparky model, the returned function rejects with a clear error.
 */
export function makeCommanderRunPrompt(input: CommanderPromptBindingInput): RunPrompt {
  const instanceId: string = input.modelSelection.instanceId;
  if (instanceId !== SPARKY_INSTANCE_ID) {
    return async () => {
      throw new Error(
        `Output checks for this Commander need a Sparky model. This Commander uses "${instanceId}", and generic prompts for that provider are not supported yet.`,
      );
    };
  }
  return (prompt) =>
    Effect.runPromise(
      runSparkyTextGeneration({
        binaryPath: input.binaryPath,
        cwd: input.cwd,
        prompt,
        model: input.modelSelection.model,
        environment: input.environment,
        ...resolveSparkyTextGenerationRuntimeOptions({
          modelSelection: input.modelSelection,
          environment: input.environment,
        }),
      }).pipe(Effect.map((result) => result.response)),
    );
}
