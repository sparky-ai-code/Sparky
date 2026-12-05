import { ElevationProgramRequest } from "@sparky/contracts";
import * as Schema from "effect/Schema";
import { Tool, Toolkit } from "effect/unstable/ai";

export const RequestElevationTool = Tool.make("sparky_request_elevation", {
  description:
    "Ask the user for administrator permission to run one program elevated on this Windows computer, for actions that need admin rights (for example installing a service, changing protected system settings, or writing to protected paths). Sparky shows the exact file and arguments and the reason to the user. The user must approve in Sparky, then accepts the Windows UAC prompt. Returns the exit code and captured output if it ran. Returns status not_elevated with a reason if the user declined or cancelled, and then you must not retry. Use only when an admin-only action is required. The program path must be absolute.",
  parameters: ElevationProgramRequest,
  success: Schema.Unknown,
  failure: Schema.Never,
})
  .annotate(Tool.Title, "Request administrator permission")
  .annotate(Tool.OpenWorld, true)
  .annotate(Tool.Destructive, true);

export const ElevationToolkit = Toolkit.make(RequestElevationTool);
