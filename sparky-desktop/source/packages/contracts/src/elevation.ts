import * as Schema from "effect/Schema";

import { TrimmedNonEmptyString } from "./baseSchemas.ts";

export const ELEVATION_MAX_FILE_LENGTH = 1024;
export const ELEVATION_MAX_ARGUMENTS = 64;
export const ELEVATION_MAX_ARGUMENT_LENGTH = 4096;
export const ELEVATION_MAX_REASON_LENGTH = 1000;

/**
 * One program the agent wants to run as administrator. `file` must be an
 * absolute path so the approval dialog shows exactly what will execute. The
 * arguments are passed as an argv list and never through a shell.
 */
export const ElevationProgramRequest = Schema.Struct({
  file: TrimmedNonEmptyString.check(Schema.isMaxLength(ELEVATION_MAX_FILE_LENGTH)).annotate({
    description: "Absolute path to the executable to run elevated.",
  }),
  arguments: Schema.Array(Schema.String.check(Schema.isMaxLength(ELEVATION_MAX_ARGUMENT_LENGTH)))
    .check(Schema.isMaxLength(ELEVATION_MAX_ARGUMENTS))
    .annotate({ description: "Command-line arguments, passed as an argument list." }),
  reason: TrimmedNonEmptyString.check(Schema.isMaxLength(ELEVATION_MAX_REASON_LENGTH)).annotate({
    description: "Why administrator permission is needed. Shown to the user for approval.",
  }),
});
export type ElevationProgramRequest = typeof ElevationProgramRequest.Type;

/** A pending approval, pushed to connected clients for the approval dialog. */
export const ElevationApprovalRequest = Schema.Struct({
  requestId: TrimmedNonEmptyString,
  file: Schema.String,
  arguments: Schema.Array(Schema.String),
  reason: Schema.String,
  createdAt: Schema.String,
});
export type ElevationApprovalRequest = typeof ElevationApprovalRequest.Type;

export const ElevationStreamEvent = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("requested"),
    request: ElevationApprovalRequest,
  }),
  Schema.Struct({
    type: Schema.Literal("resolved"),
    requestId: Schema.String,
  }),
]);
export type ElevationStreamEvent = typeof ElevationStreamEvent.Type;

export const ElevationDecision = Schema.Literals(["approve", "decline"]);
export type ElevationDecision = typeof ElevationDecision.Type;

export const ElevationRespondInput = Schema.Struct({
  requestId: TrimmedNonEmptyString,
  decision: ElevationDecision,
});
export type ElevationRespondInput = typeof ElevationRespondInput.Type;

export class ElevationRequestNotFoundError extends Schema.TaggedErrorClass<ElevationRequestNotFoundError>()(
  "ElevationRequestNotFoundError",
  {
    requestId: Schema.String,
  },
) {
  override get message(): string {
    return `No pending administrator permission request '${this.requestId}'. It may have expired or been answered already.`;
  }
}
