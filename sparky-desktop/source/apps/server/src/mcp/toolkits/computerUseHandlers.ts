import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import * as ServerSettings from "../../serverSettings.ts";
import { getSharedComputerUseDriver } from "../ComputerUseDriver.ts";
import { ComputerUseToolkit } from "./computerUseTools.ts";

const DISABLED = {
  error:
    "Computer use is disabled. Ask the user to enable it in Settings > Computer use before retrying.",
};

/**
 * Settings are captured once when the toolkit layer is built, so handler effects
 * have no requirements. Settings read failures are infrastructure defects here.
 */
export const ComputerUseToolkitHandlersLive = ComputerUseToolkit.toLayer(
  Effect.gen(function* () {
    const settings = yield* ServerSettings.ServerSettingsService;

    return {
      sparky_computer_use_list_tools: () =>
        Effect.gen(function* () {
          if (!(yield* settings.getSettings).computerUse.enabled) return DISABLED;
          const driver = yield* getSharedComputerUseDriver();
          return yield* driver.listTools().pipe(
            Effect.map((tools) => ({ tools })),
            Effect.catch((error) => Effect.succeed({ error: error.message })),
          );
        }).pipe(Effect.orDie),
      sparky_computer_use_call_tool: (input) =>
        Effect.gen(function* () {
          if (!(yield* settings.getSettings).computerUse.enabled) return DISABLED;
          const driver = yield* getSharedComputerUseDriver();
          return yield* driver
            .callTool(input.toolName, input.arguments)
            .pipe(Effect.catch((error) => Effect.succeed({ error: error.message })));
        }).pipe(Effect.orDie),
    };
  }),
);
