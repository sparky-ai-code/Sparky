import { describe, expect, it, vi } from "vite-plus/test";

import type { ElevationProgramRequest } from "@sparky/contracts";

import { type ElevationApprovalOutcome, runElevationWithApproval } from "./elevationGate.ts";
import type { ElevationOutcome } from "./windowsElevation.ts";

const request: ElevationProgramRequest = {
  file: "C:\\Windows\\System32\\sc.exe",
  arguments: ["query", "Spooler"],
  reason: "Check the print spooler",
};

const makeDeps = (approval: ElevationApprovalOutcome, outcome?: ElevationOutcome) => ({
  platform: "win32" as NodeJS.Platform,
  requestApproval: vi.fn(async (_request: ElevationProgramRequest) => approval),
  run: vi.fn(async (_request: ElevationProgramRequest): Promise<ElevationOutcome> => {
    return outcome ?? { status: "cancelled" };
  }),
});

describe("runElevationWithApproval", () => {
  it("does not ask for approval or run on non-Windows hosts", async () => {
    const deps = makeDeps("approved");
    const result = await runElevationWithApproval(request, { ...deps, platform: "darwin" });
    expect(result).toMatchObject({ status: "not_elevated", reason: "unsupported_platform" });
    expect(deps.requestApproval).not.toHaveBeenCalled();
    expect(deps.run).not.toHaveBeenCalled();
  });

  it("rejects relative program paths before asking the user", async () => {
    const deps = makeDeps("approved");
    const result = await runElevationWithApproval({ ...request, file: "sc.exe" }, deps);
    expect(result).toMatchObject({ status: "not_elevated", reason: "invalid_request" });
    expect(deps.requestApproval).not.toHaveBeenCalled();
    expect(deps.run).not.toHaveBeenCalled();
  });

  it("never reaches UAC when no Sparky window can show the approval", async () => {
    const deps = makeDeps("no_ui");
    const result = await runElevationWithApproval(request, deps);
    expect(result).toMatchObject({ status: "not_elevated", reason: "no_approval_ui" });
    expect(deps.run).not.toHaveBeenCalled();
  });

  it("never reaches UAC when the user declines in the Sparky dialog", async () => {
    const deps = makeDeps("declined");
    const result = await runElevationWithApproval(request, deps);
    expect(result).toMatchObject({ status: "not_elevated", reason: "declined", elevated: false });
    expect(deps.requestApproval).toHaveBeenCalledWith(request);
    expect(deps.run).not.toHaveBeenCalled();
  });

  it("does not run when the approval request times out", async () => {
    const deps = makeDeps("timed_out");
    const result = await runElevationWithApproval(request, deps);
    expect(result).toMatchObject({ status: "not_elevated", reason: "approval_timed_out" });
    expect(deps.run).not.toHaveBeenCalled();
  });

  it("returns not elevated on UAC cancel and makes exactly one launch attempt", async () => {
    const deps = makeDeps("approved", { status: "cancelled" });
    const result = await runElevationWithApproval(request, deps);
    expect(result).toMatchObject({
      status: "not_elevated",
      reason: "uac_cancelled",
      elevated: false,
    });
    expect(deps.run).toHaveBeenCalledTimes(1);
  });

  it("passes the exit code and output through after approval and UAC", async () => {
    const deps = makeDeps("approved", {
      status: "completed",
      exitCode: 1060,
      stdout: "",
      stderr: "The specified service does not exist.",
    });
    expect(await runElevationWithApproval(request, deps)).toEqual({
      status: "completed",
      elevated: true,
      exitCode: 1060,
      stdout: "",
      stderr: "The specified service does not exist.",
    });
  });

  it("reports an elevated-step failure as an error after UAC was accepted", async () => {
    const deps = makeDeps("approved", {
      status: "failed",
      phase: "helper",
      message: "File not found",
    });
    expect(await runElevationWithApproval(request, deps)).toEqual({
      status: "error",
      elevated: true,
      message: "File not found",
    });
  });

  it("treats a launcher failure as not elevated", async () => {
    const deps = makeDeps("approved", { status: "failed", phase: "launch", message: "denied" });
    const result = await runElevationWithApproval(request, deps);
    expect(result).toMatchObject({ status: "not_elevated", reason: "launch_failed" });
  });

  it("treats a thrown launch as not elevated", async () => {
    const deps = {
      ...makeDeps("approved"),
      run: async () => {
        throw new Error("temp dir unavailable");
      },
    };
    const result = await runElevationWithApproval(request, deps);
    expect(result).toMatchObject({ status: "not_elevated", reason: "launch_failed" });
  });
});
