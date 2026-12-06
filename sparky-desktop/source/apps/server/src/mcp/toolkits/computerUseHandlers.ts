import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import * as ServerSettings from "../../serverSettings.ts";
import { getSharedComputerUseDriver } from "../ComputerUseDriver.ts";
import { ComputerUseToolkit } from "./computerUseTools.ts";

const DISABLED = {
  error:
    "Computer use is disabled. Ask the user to enable it in Settings > Computer use before retrying.",
};

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The computer-use driver failed or is unavailable. The message is safe to show. */
class ComputerUseDriverError extends Schema.TaggedErrorClass<ComputerUseDriverError>()(
  "ComputerUseDriverError",
  { message: Schema.String },
) {}

const handlers = {
  sparky_computer_use_list_tools: () =>
    Effect.gen(function* () {
      const settings = yield* ServerSettings.ServerSettingsService;
      if (!(yield* settings.getSettings).computerUse.enabled) return DISABLED;
      return yield* Effect.tryPromise({
        try: () => getSharedComputerUseDriver().listTools(),
        catch: (error) => new ComputerUseDriverError({ message: message(error) }),
      }).pipe(
        Effect.map((tools) => ({ tools })),
        Effect.catch((error) => Effect.succeed({ error: error.message })),
      );
    }),
  sparky_computer_use_call_tool: (input) =>
    Effect.gen(function* () {
      const settings = yield* ServerSettings.ServerSettingsService;
      if (!(yield* settings.getSettings).computerUse.enabled) return DISABLED;
      return yield* Effect.tryPromise({
        try: () => getSharedComputerUseDriver().callTool(input.toolName, input.arguments),
        catch: (error) => new ComputerUseDriverError({ message: message(error) }),
      }).pipe(Effect.catch((error) => Effect.succeed({ error: error.message })));
    }),
} satisfies Parameters<typeof ComputerUseToolkit.toLayer>[0];

export const ComputerUseToolkitHandlersLive = ComputerUseToolkit.toLayer(handlers);
