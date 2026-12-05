import * as NodePath from "node:path";

import type { ElevationProgramRequest } from "@sparky/contracts";

import type { ElevationOutcome } from "./windowsElevation.ts";

/**
 * Gate for administrator actions. The order is fixed: platform check, request
 * validation, user approval in the Sparky UI, and only then the elevated run.
 * Nothing reaches the UAC launch unless the user approved this request.
 */

export type ElevationApprovalOutcome =
  | "approved"
  | "declined"
  /** No Sparky client is connected to show the approval dialog. */
  | "no_ui"
  | "timed_out";

export type ElevationToolResult =
  | {
      readonly status: "completed";
      readonly elevated: true;
      readonly exitCode: number | null;
      readonly stdout: string;
      readonly stderr: string;
    }
  | {
      /** UAC was accepted, but the elevated step itself failed. */
      readonly status: "error";
      readonly elevated: true;
      readonly message: string;
    }
  | {
      /** Not elevated. Nothing ran and the agent must not retry. */
      readonly status: "not_elevated";
      readonly elevated: false;
      readonly reason:
        | "unsupported_platform"
        | "invalid_request"
        | "no_approval_ui"
        | "declined"
        | "approval_timed_out"
        | "uac_cancelled"
        | "launch_failed";
      readonly message: string;
    };

export interface ElevationGateDependencies {
  readonly platform: NodeJS.Platform;
  readonly requestApproval: (request: ElevationProgramRequest) => Promise<ElevationApprovalOutcome>;
  readonly run: (request: ElevationProgramRequest) => Promise<ElevationOutcome>;
}

const notElevated = (
  reason: Extract<ElevationToolResult, { status: "not_elevated" }>["reason"],
  message: string,
): ElevationToolResult => ({ status: "not_elevated", elevated: false, reason, message });

export const runElevationWithApproval = async (
  request: ElevationProgramRequest,
  deps: ElevationGateDependencies,
): Promise<ElevationToolResult> => {
  if (deps.platform !== "win32") {
    return notElevated(
      "unsupported_platform",
      "Administrator permission can only be requested on Windows. Nothing was run.",
    );
  }
  if (!NodePath.win32.isAbsolute(request.file)) {
    return notElevated(
      "invalid_request",
      "The program path must be an absolute path. Nothing was run.",
    );
  }

  const decision = await deps.requestApproval(request);
  switch (decision) {
    case "no_ui":
      return notElevated(
        "no_approval_ui",
        "Sparky could not ask for approval because no Sparky window is connected. Nothing was run.",
      );
    case "declined":
      return notElevated(
        "declined",
        "The user declined administrator permission. Nothing was run.",
      );
    case "timed_out":
      return notElevated(
        "approval_timed_out",
        "The user did not respond to the administrator permission request. Nothing was run.",
      );
    case "approved":
      break;
  }

  let outcome: ElevationOutcome;
  try {
    outcome = await deps.run(request);
  } catch (error) {
    return notElevated(
      "launch_failed",
      `Administrator permission could not be requested: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  switch (outcome.status) {
    case "completed":
      return {
        status: "completed",
        elevated: true,
        exitCode: outcome.exitCode,
        stdout: outcome.stdout,
        stderr: outcome.stderr,
      };
    case "cancelled":
      return notElevated(
        "uac_cancelled",
        "The user cancelled the Windows administrator prompt. Nothing was run.",
      );
    case "failed":
      if (outcome.phase === "launch") {
        return notElevated(
          "launch_failed",
          `Administrator permission could not be requested: ${outcome.message}`,
        );
      }
      return { status: "error", elevated: true, message: outcome.message };
  }
};
