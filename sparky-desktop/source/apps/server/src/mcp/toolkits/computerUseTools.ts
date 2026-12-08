import { ServerSettingsError } from "@sparky/contracts";
import * as Schema from "effect/Schema";
import { Tool, Toolkit } from "effect/unstable/ai";

import * as ServerSettings from "../../serverSettings.ts";

// Handlers read the computer-use setting, so the settings service and its error are part of the tool contract.
const dependencies = [ServerSettings.ServerSettingsService];

export const ComputerUseListTools = Tool.make("sparky_computer_use_list_tools", {
  description:
    "List the computer-use tools (screenshots, clicking, typing, window control) available on the user's computer. Only works when the user has enabled computer use in Sparky settings. Call this before sparky_computer_use_call_tool.",
  // Must be a non-empty struct: an empty one serialises to a JSON schema with no
  // top-level `type: "object"`, which providers reject, failing every turn.
  parameters: Schema.Struct({ refresh: Schema.optional(Schema.Boolean) }),
  success: Schema.Unknown,
  failure: ServerSettingsError,
  dependencies,
})
  .annotate(Tool.Title, "List computer-use tools")
  .annotate(Tool.OpenWorld, true)
  .annotate(Tool.Destructive, false);

export const ComputerUseCallTool = Tool.make("sparky_computer_use_call_tool", {
  description:
    "Call a computer-use tool to interact with the user's computer. Use sparky_computer_use_list_tools first for exact tool names and arguments. Ask the user before irreversible actions such as sending messages or submitting forms.",
  parameters: Schema.Struct({
    toolName: Schema.String,
    arguments: Schema.Record(Schema.String, Schema.Unknown),
  }),
  success: Schema.Unknown,
  failure: ServerSettingsError,
  dependencies,
})
  .annotate(Tool.Title, "Call computer-use tool")
  .annotate(Tool.OpenWorld, true)
  .annotate(Tool.Destructive, true);

export const ComputerUseToolkit = Toolkit.make(ComputerUseListTools, ComputerUseCallTool);
