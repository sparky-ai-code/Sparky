import * as NodeChildProcess from "node:child_process";
import * as NodeFs from "node:fs/promises";
import * as NodeOs from "node:os";
import * as NodePath from "node:path";

import type { ElevationProgramRequest } from "@sparky/contracts";

/**
 * Runs one program elevated on Windows.
 *
 * Sparky's server stays unelevated. It writes the approved request to a
 * private temp directory and starts an unelevated PowerShell launcher. The
 * launcher calls `Start-Process -Verb RunAs`, which shows the normal UAC
 * consent prompt. The elevated child is a short-lived PowerShell that runs the
 * program with captured output, writes `result.json`, and exits. The server
 * reads that file after the child exits.
 *
 * Nothing here bypasses UAC or handles credentials. Callers must obtain user
 * approval before calling `runWindowsElevatedProgram`.
 */

export type ElevationOutcome =
  | {
      readonly status: "completed";
      readonly exitCode: number | null;
      readonly stdout: string;
      readonly stderr: string;
    }
  /** The user dismissed the UAC prompt (Win32 error 1223). Nothing ran. */
  | { readonly status: "cancelled" }
  /**
   * `phase: "launch"` means elevation never started. `phase: "helper"` means
   * UAC was accepted but the elevated step failed, for example because the
   * program was not found or timed out.
   */
  | { readonly status: "failed"; readonly phase: "launch" | "helper"; readonly message: string };

export interface ElevationLaunchInput {
  readonly launcherScript: string;
  readonly requestDir: string;
  readonly timeoutMs: number;
}

export interface ElevationLaunchOutput {
  readonly stdout: string;
  readonly stderr: string;
}

/** Runs the unelevated launcher. Injected so tests can mock the UAC launch. */
export type ElevationLauncher = (input: ElevationLaunchInput) => Promise<ElevationLaunchOutput>;

export const ELEVATION_DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;
export const ELEVATION_MAX_CAPTURED_OUTPUT_CHARS = 64 * 1024;
const STATUS_PREFIX = "SPARKY_ELEVATION:";
const UTF8_BOM = "﻿";

/** Single-quoted PowerShell string literal. Only `'` needs escaping. */
export const toPowerShellLiteral = (value: string): string => `'${value.replaceAll("'", "''")}'`;

/**
 * Script that runs inside the elevated child. The argument quoting follows the
 * MSVCRT rules, because ProcessStartInfo.ArgumentList is not available on
 * Windows PowerShell 5.1.
 */
export const buildElevatedHelperScript = (input: {
  readonly requestPath: string;
  readonly resultPath: string;
  readonly timeoutMs: number;
}): string =>
  String.raw`$ErrorActionPreference = 'Stop'
$requestPath = ${toPowerShellLiteral(input.requestPath)}
$resultPath = ${toPowerShellLiteral(input.resultPath)}
$timeoutMs = ${Math.trunc(input.timeoutMs)}
function Join-SparkyArgument([string]$value) {
  if ($value.Length -gt 0 -and $value -notmatch '[\s"]') { return $value }
  return '"' + ($value -replace '(\\*)"', '$1$1\"' -replace '(\\+)$', '$1$1') + '"'
}
$result = [ordered]@{ exitCode = $null; stdout = ''; stderr = ''; error = $null }
try {
  $request = Get-Content -LiteralPath $requestPath -Raw -Encoding UTF8 | ConvertFrom-Json
  $arguments = @($request.arguments | ForEach-Object { [string]$_ })
  $startInfo = New-Object System.Diagnostics.ProcessStartInfo
  $startInfo.FileName = [string]$request.file
  $startInfo.Arguments = (@($arguments | ForEach-Object { Join-SparkyArgument $_ }) -join ' ')
  $startInfo.UseShellExecute = $false
  $startInfo.CreateNoWindow = $true
  $startInfo.RedirectStandardInput = $true
  $startInfo.RedirectStandardOutput = $true
  $startInfo.RedirectStandardError = $true
  $process = [System.Diagnostics.Process]::Start($startInfo)
  $process.StandardInput.Close()
  $stdoutTask = $process.StandardOutput.ReadToEndAsync()
  $stderrTask = $process.StandardError.ReadToEndAsync()
  if ($process.WaitForExit($timeoutMs)) {
    $process.WaitForExit()
    $result.exitCode = $process.ExitCode
  } else {
    $process.Kill()
    $result.error = "The elevated program did not finish within $timeoutMs ms and was stopped."
  }
  $result.stdout = $stdoutTask.Result
  $result.stderr = $stderrTask.Result
} catch {
  $result.error = $_.Exception.Message
}
$json = $result | ConvertTo-Json -Depth 4
[System.IO.File]::WriteAllText($resultPath, $json, (New-Object System.Text.UTF8Encoding $false))
`;

/**
 * Unelevated launcher. It prints one `SPARKY_ELEVATION:<status>` line:
 * `launched`, `cancelled` (UAC dismissed), or `failed:<message>`.
 */
export const buildLauncherScript = (input: { readonly helperPath: string }): string =>
  String.raw`$ErrorActionPreference = 'Stop'
$helperPath = ${toPowerShellLiteral(input.helperPath)}
$powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$argumentList = '-NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -WindowStyle Hidden -File "' + $helperPath + '"'
try {
  Start-Process -FilePath $powershell -ArgumentList $argumentList -Verb RunAs -WindowStyle Hidden -Wait | Out-Null
  Write-Output '${STATUS_PREFIX}launched'
} catch {
  $cancelled = $false
  $current = $_.Exception
  while ($null -ne $current) {
    if ($current -is [System.ComponentModel.Win32Exception] -and $current.NativeErrorCode -eq 1223) { $cancelled = $true }
    $current = $current.InnerException
  }
  if ($cancelled -or $_.Exception.Message -match 'canceled by the user|cancelled by the user') {
    Write-Output '${STATUS_PREFIX}cancelled'
  } else {
    Write-Output ('${STATUS_PREFIX}failed:' + ($_.Exception.Message -replace '[\r\n]+', ' '))
  }
}
`;

/** Base64 UTF-16LE, the form `powershell -EncodedCommand` expects. */
export const encodePowerShellCommand = (script: string): string =>
  Buffer.from(script, "utf16le").toString("base64");

export type LauncherStatus =
  | { readonly kind: "launched" }
  | { readonly kind: "cancelled" }
  | { readonly kind: "failed"; readonly message: string };

export const parseLauncherStatus = (stdout: string): LauncherStatus => {
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith(STATUS_PREFIX)) continue;
    const status = line.slice(STATUS_PREFIX.length);
    if (status === "launched") return { kind: "launched" };
    if (status === "cancelled") return { kind: "cancelled" };
    if (status.startsWith("failed:")) {
      return { kind: "failed", message: status.slice("failed:".length).trim() || "Unknown error." };
    }
  }
  return { kind: "failed", message: "The elevation launcher did not report a status." };
};

const truncate = (value: string): string =>
  value.length <= ELEVATION_MAX_CAPTURED_OUTPUT_CHARS
    ? value
    : `${value.slice(0, ELEVATION_MAX_CAPTURED_OUTPUT_CHARS)}\n[output truncated]`;

export const parseElevationResult = (raw: string): ElevationOutcome => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.startsWith(UTF8_BOM) ? raw.slice(1) : raw);
  } catch {
    return {
      status: "failed",
      phase: "helper",
      message: "The elevated helper wrote an unreadable result.",
    };
  }
  if (typeof parsed !== "object" || parsed === null) {
    return {
      status: "failed",
      phase: "helper",
      message: "The elevated helper wrote an invalid result.",
    };
  }
  const record = parsed as Record<string, unknown>;
  if (typeof record.error === "string" && record.error.length > 0) {
    return { status: "failed", phase: "helper", message: record.error };
  }
  const exitCode = typeof record.exitCode === "number" ? record.exitCode : null;
  return {
    status: "completed",
    exitCode,
    stdout: truncate(typeof record.stdout === "string" ? record.stdout : ""),
    stderr: truncate(typeof record.stderr === "string" ? record.stderr : ""),
  };
};

/** Default launcher: runs the unelevated launcher with Windows PowerShell. */
export const powerShellLauncher: ElevationLauncher = ({ launcherScript, timeoutMs }) =>
  new Promise((resolve, reject) => {
    NodeChildProcess.execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-EncodedCommand", encodePowerShellCommand(launcherScript)],
      { windowsHide: true, timeout: timeoutMs + 60_000, maxBuffer: 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          reject(error);
          return;
        }
        resolve({ stdout: String(stdout), stderr: String(stderr) });
      },
    );
  });

export interface RunWindowsElevatedProgramOptions {
  readonly launch?: ElevationLauncher;
  readonly workRoot?: string;
  readonly timeoutMs?: number;
}

/**
 * Runs the approved program elevated. Call only after the user has approved
 * this exact request. A cancelled UAC prompt returns `cancelled` and is not
 * retried.
 */
export const runWindowsElevatedProgram = async (
  request: ElevationProgramRequest,
  options: RunWindowsElevatedProgramOptions = {},
): Promise<ElevationOutcome> => {
  const launch = options.launch ?? powerShellLauncher;
  const timeoutMs = options.timeoutMs ?? ELEVATION_DEFAULT_TIMEOUT_MS;
  const requestDir = await NodeFs.mkdtemp(
    NodePath.join(options.workRoot ?? NodeOs.tmpdir(), "sparky-elevation-"),
  );
  try {
    const requestPath = NodePath.join(requestDir, "request.json");
    const resultPath = NodePath.join(requestDir, "result.json");
    const helperPath = NodePath.join(requestDir, "run-elevated.ps1");
    await NodeFs.writeFile(
      requestPath,
      JSON.stringify({ file: request.file, arguments: request.arguments }),
      "utf8",
    );
    await NodeFs.writeFile(
      helperPath,
      UTF8_BOM + buildElevatedHelperScript({ requestPath, resultPath, timeoutMs }),
      "utf8",
    );

    let output: ElevationLaunchOutput;
    try {
      output = await launch({
        launcherScript: buildLauncherScript({ helperPath }),
        requestDir,
        timeoutMs,
      });
    } catch (error) {
      return {
        status: "failed",
        phase: "launch",
        message: error instanceof Error ? error.message : String(error),
      };
    }

    const status = parseLauncherStatus(output.stdout);
    if (status.kind === "cancelled") return { status: "cancelled" };
    if (status.kind === "failed") {
      return { status: "failed", phase: "launch", message: status.message };
    }

    const raw = await NodeFs.readFile(resultPath, "utf8").catch(() => null);
    if (raw === null) {
      return {
        status: "failed",
        phase: "helper",
        message: "Administrator permission was granted, but the elevated helper did not finish.",
      };
    }
    return parseElevationResult(raw);
  } finally {
    await NodeFs.rm(requestDir, { recursive: true, force: true }).catch(() => undefined);
  }
};
