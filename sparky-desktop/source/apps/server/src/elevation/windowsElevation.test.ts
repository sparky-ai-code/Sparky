import * as NodeFs from "node:fs/promises";
import * as NodeOs from "node:os";
import * as NodePath from "node:path";

import { describe, expect, it, vi } from "vite-plus/test";

import {
  buildElevatedHelperScript,
  buildLauncherScript,
  type ElevationLaunchInput,
  parseElevationResult,
  parseLauncherStatus,
  runWindowsElevatedProgram,
  toPowerShellLiteral,
} from "./windowsElevation.ts";

const request = {
  file: "C:\\Windows\\System32\\sc.exe",
  arguments: ["create", "SparkyTest", "binPath=", "C:\\x y\\svc.exe"],
  reason: "Install the test service",
};

const makeWorkRoot = () => NodeFs.mkdtemp(NodePath.join(NodeOs.tmpdir(), "sparky-elevation-test-"));

describe("runWindowsElevatedProgram", () => {
  it("returns cancelled when the user dismisses UAC, and never retries", async () => {
    const workRoot = await makeWorkRoot();
    const launch = vi.fn(async (_input: ElevationLaunchInput) => ({
      stdout: "SPARKY_ELEVATION:cancelled\r\n",
      stderr: "",
    }));

    const outcome = await runWindowsElevatedProgram(request, { launch, workRoot });

    expect(outcome).toEqual({ status: "cancelled" });
    expect(launch).toHaveBeenCalledTimes(1);
    expect(await NodeFs.readdir(workRoot)).toEqual([]);
  });

  it("returns the exit code and captured output from the elevated helper", async () => {
    const workRoot = await makeWorkRoot();
    const launch = vi.fn(async (input: ElevationLaunchInput) => {
      const resultPath = NodePath.join(input.requestDir, "result.json");
      const requestJson = JSON.parse(
        await NodeFs.readFile(NodePath.join(input.requestDir, "request.json"), "utf8"),
      );
      expect(requestJson).toEqual({ file: request.file, arguments: request.arguments });
      await NodeFs.writeFile(
        resultPath,
        `\uFEFF${JSON.stringify({ exitCode: 7, stdout: "created\n", stderr: "warn", error: null })}`,
        "utf8",
      );
      return { stdout: "SPARKY_ELEVATION:launched\n", stderr: "" };
    });

    const outcome = await runWindowsElevatedProgram(request, { launch, workRoot });

    expect(outcome).toEqual({
      status: "completed",
      exitCode: 7,
      stdout: "created\n",
      stderr: "warn",
    });
    expect(launch).toHaveBeenCalledTimes(1);
    expect(await NodeFs.readdir(workRoot)).toEqual([]);
  });

  it("reports a helper failure when UAC was accepted but the program did not run", async () => {
    const workRoot = await makeWorkRoot();
    const launch = async (input: ElevationLaunchInput) => {
      await NodeFs.writeFile(
        NodePath.join(input.requestDir, "result.json"),
        JSON.stringify({ exitCode: null, stdout: "", stderr: "", error: "File not found" }),
        "utf8",
      );
      return { stdout: "SPARKY_ELEVATION:launched", stderr: "" };
    };

    expect(await runWindowsElevatedProgram(request, { launch, workRoot })).toEqual({
      status: "failed",
      phase: "helper",
      message: "File not found",
    });
  });

  it("reports a helper failure when the elevated step produced no result", async () => {
    const launch = async () => ({ stdout: "SPARKY_ELEVATION:launched", stderr: "" });
    const outcome = await runWindowsElevatedProgram(request, {
      launch,
      workRoot: await makeWorkRoot(),
    });
    expect(outcome).toMatchObject({ status: "failed", phase: "helper" });
  });

  it("reports a launch failure without running anything elevated", async () => {
    const launch = async () => ({
      stdout: "SPARKY_ELEVATION:failed:Access is denied.",
      stderr: "",
    });
    expect(
      await runWindowsElevatedProgram(request, { launch, workRoot: await makeWorkRoot() }),
    ).toEqual({ status: "failed", phase: "launch", message: "Access is denied." });
  });

  it("reports a launch failure when the launcher process throws", async () => {
    const launch = async () => {
      throw new Error("powershell.exe not found");
    };
    expect(
      await runWindowsElevatedProgram(request, { launch, workRoot: await makeWorkRoot() }),
    ).toEqual({ status: "failed", phase: "launch", message: "powershell.exe not found" });
  });
});

describe("launcher and helper scripts", () => {
  it("uses the RunAs verb and the Win32 1223 cancel code in the launcher", () => {
    const script = buildLauncherScript({ helperPath: "C:\\tmp\\run-elevated.ps1" });
    expect(script).toContain("-Verb RunAs");
    expect(script).toContain("NativeErrorCode -eq 1223");
    expect(script).toContain("SPARKY_ELEVATION:cancelled");
  });

  it("escapes single quotes in paths written into PowerShell literals", () => {
    expect(toPowerShellLiteral("C:\\Users\\O'Brien\\tmp")).toBe("'C:\\Users\\O''Brien\\tmp'");
    const helper = buildElevatedHelperScript({
      requestPath: "C:\\Users\\O'Brien\\request.json",
      resultPath: "C:\\Users\\O'Brien\\result.json",
      timeoutMs: 1234.9,
    });
    expect(helper).toContain("$requestPath = 'C:\\Users\\O''Brien\\request.json'");
    expect(helper).toContain("$timeoutMs = 1234");
  });

  it("parses the launcher status line even with surrounding output", () => {
    expect(parseLauncherStatus("noise\r\nSPARKY_ELEVATION:launched\r\n")).toEqual({
      kind: "launched",
    });
    expect(parseLauncherStatus("")).toMatchObject({ kind: "failed" });
  });

  it("parses results with a UTF-8 BOM and truncates oversized output", () => {
    const huge = "a".repeat(70 * 1024);
    const outcome = parseElevationResult(
      `\uFEFF${JSON.stringify({ exitCode: 0, stdout: huge, stderr: "", error: null })}`,
    );
    expect(outcome.status).toBe("completed");
    if (outcome.status !== "completed") return;
    expect(outcome.stdout.endsWith("[output truncated]")).toBe(true);
    expect(outcome.exitCode).toBe(0);
  });
});
