// The only Node child_process call in the computer-use driver.
//
// The Effect platform spawner (ChildProcessSpawner) builds its own spawn options
// and has no windowsHide option. The Cua Driver is a console-subsystem
// executable, so without windowsHide: true a Windows host can flash a console
// window. This file keeps that one flag. Everything the driver does with the
// process is exposed as Effect values.
// @effect-diagnostics-next-line nodeBuiltinImport:off
import * as NodeChildProcess from "node:child_process";

import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";

export class ComputerUseProcessError extends Data.TaggedError("ComputerUseProcessError")<{
  readonly code: string | undefined;
  readonly message: string;
}> {}

export interface DriverProcess {
  readonly write: (text: string) => void;
  readonly stdoutLines: Stream.Stream<string, ComputerUseProcessError>;
  readonly stderr: Stream.Stream<Uint8Array, ComputerUseProcessError>;
  /** Completes when the process exits; fails if it reports an error after starting. */
  readonly exited: Effect.Effect<void, ComputerUseProcessError>;
  readonly kill: Effect.Effect<void>;
}

const toProcessError = (cause: unknown): ComputerUseProcessError => {
  const error = cause instanceof Error ? cause : new Error(String(cause));
  return new ComputerUseProcessError({
    code: (error as NodeJS.ErrnoException).code,
    message: error.message,
  });
};

const hasExited = (child: NodeChildProcess.ChildProcessWithoutNullStreams) =>
  child.exitCode !== null || child.signalCode !== null;

/**
 * Stops the process and its Windows children. Windows uses taskkill /T so a
 * wedged driver's helpers do not outlive it. execFile with windowsHide avoids
 * opening a shell window for the kill.
 */
const stopProcess = (child: NodeChildProcess.ChildProcessWithoutNullStreams) =>
  Effect.callback<void>((resume) => {
    if (hasExited(child)) {
      resume(Effect.void);
      return;
    }
    if (process.platform === "win32" && child.pid !== undefined) {
      NodeChildProcess.execFile(
        "taskkill",
        ["/pid", String(child.pid), "/T", "/F"],
        { windowsHide: true },
        () => resume(Effect.void),
      );
      return;
    }
    child.kill("SIGTERM");
    resume(Effect.void);
  });

/**
 * Spawns the driver with stdio piped, no shell, and a hidden window. The process
 * is stopped when the surrounding scope closes.
 */
export const spawnDriverProcess = (input: {
  readonly command: string;
  readonly args: ReadonlyArray<string>;
  readonly env: NodeJS.ProcessEnv;
}) =>
  Effect.gen(function* () {
    const child = yield* Effect.acquireRelease(
      Effect.callback<NodeChildProcess.ChildProcessWithoutNullStreams, ComputerUseProcessError>(
        (resume) => {
          const spawned = NodeChildProcess.spawn(input.command, [...input.args], {
            env: input.env,
            windowsHide: true,
            shell: false,
            detached: false,
            stdio: ["pipe", "pipe", "pipe"],
          });
          let started = false;
          spawned.once("spawn", () => {
            started = true;
            resume(Effect.succeed(spawned));
          });
          spawned.once("error", (cause) => {
            // Errors after start are reported through `exited`.
            if (!started) resume(Effect.fail(toProcessError(cause)));
          });
        },
      ),
      (child) => stopProcess(child),
    );

    const exited = Effect.callback<void, ComputerUseProcessError>((resume) => {
      if (hasExited(child)) {
        resume(Effect.void);
        return;
      }
      let settled = false;
      child.once("exit", () => {
        if (settled) return;
        settled = true;
        resume(Effect.void);
      });
      child.once("error", (cause) => {
        if (settled) return;
        settled = true;
        resume(Effect.fail(toProcessError(cause)));
      });
    });

    const driver: DriverProcess = {
      write: (text) => {
        child.stdin.write(text);
      },
      stdoutLines: Stream.fromAsyncIterable(child.stdout, toProcessError).pipe(
        Stream.decodeText(),
        Stream.splitLines,
      ),
      stderr: Stream.fromAsyncIterable(child.stderr, toProcessError),
      exited,
      kill: stopProcess(child),
    };
    return driver;
  });
