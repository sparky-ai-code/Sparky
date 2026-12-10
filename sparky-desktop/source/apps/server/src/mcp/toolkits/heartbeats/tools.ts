import {
  THREAD_HEARTBEAT_MAX_DELAY_SECONDS,
  THREAD_HEARTBEAT_MIN_DELAY_SECONDS,
} from "@sparky/contracts";
import * as Schema from "effect/Schema";
import { Tool } from "effect/unstable/ai";

const NonWhitespaceText = Schema.String.check(
  Schema.makeFilter(
    (value) => value.trim().length > 0 || "Text must contain non-whitespace characters.",
  ),
);

const HeartbeatDelaySeconds = Schema.Int.check(
  Schema.isBetween({
    minimum: THREAD_HEARTBEAT_MIN_DELAY_SECONDS,
    maximum: THREAD_HEARTBEAT_MAX_DELAY_SECONDS,
  }),
);

// Must be a non-empty struct: an empty one serialises to a JSON schema with no
// top-level `type: "object"`, which providers reject, hiding every Sparky tool.
// The optional field is accepted for compatibility and has no effect.
const NoParameters = Schema.Struct({ refresh: Schema.optional(Schema.Boolean) });

// Heartbeats schedule only the calling thread's own next turn, so no parameter
// names a thread. Each tool acts on the thread that invoked it.
export const HeartbeatSetTool = Tool.make("heartbeat_set", {
  description:
    "Schedule this thread's own wake-up. After delaySeconds (60 to 3600), Sparky sends prompt to this thread as a new turn, but only when the thread is idle; a due beat is skipped while the thread is running. Set recurring=true to repeat every delaySeconds; by default it fires once. Calling it again replaces this thread's heartbeat. Use it to check back on background work instead of waiting in a turn. Works for every provider.",
  parameters: Schema.Struct({
    delaySeconds: HeartbeatDelaySeconds,
    prompt: NonWhitespaceText,
    recurring: Schema.optional(Schema.Boolean),
  }),
  success: Schema.Unknown,
  failure: Schema.Never,
})
  .annotate(Tool.Title, "Schedule heartbeat")
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true);

export const HeartbeatClearTool = Tool.make("heartbeat_clear", {
  description:
    "Cancel this thread's active heartbeat, if it has one. Clearing when nothing is scheduled is a no-op.",
  parameters: NoParameters,
  success: Schema.Unknown,
  failure: Schema.Never,
})
  .annotate(Tool.Title, "Clear heartbeat")
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true);

export const HeartbeatListTool = Tool.make("heartbeat_list", {
  description:
    "Return this thread's active heartbeat with its next fire time, or null when none is scheduled.",
  parameters: NoParameters,
  success: Schema.Unknown,
  failure: Schema.Never,
})
  .annotate(Tool.Title, "List heartbeat")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true);

export const HeartbeatTools = [HeartbeatSetTool, HeartbeatClearTool, HeartbeatListTool] as const;
