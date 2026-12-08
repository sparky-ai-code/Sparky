import * as Data from "effect/Data";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";

import {
  spawnDriverProcess,
  type ComputerUseProcessError,
  type DriverProcess,
} from "./ComputerUseProcessAdapter.ts";

/**
 * Minimal stdio MCP client for the CUADriver binary (`cua-driver mcp`).
 *
 * The driver keeps per-process state (e.g. element indices from a window
 * snapshot), so one long-lived process is reused across tool calls instead of
 * spawning per call.
 *
 * The driver handles one request at a time, so calls are queued and sent in
 * order. Each call's time limit starts when it is sent, not when it was queued;
 * otherwise a slow call would make every call behind it time out. A call that
 * exceeds its limit means the driver is stuck, so the process is restarted and
 * the next call gets a fresh one.
 */

export class ComputerUseDriverError extends Data.TaggedError("ComputerUseDriverError")<{
  readonly message: string;
}> {}

export interface ComputerUseDriverOptions {
  readonly command: string;
  readonly args?: ReadonlyArray<string>;
  readonly env?: NodeJS.ProcessEnv;
  readonly requestTimeoutMs?: number;
  /** Time limits for specific tools, in place of `requestTimeoutMs`. */
  readonly toolTimeoutsMs?: Readonly<Record<string, number>>;
}

export interface ComputerUseDriver {
  readonly listTools: () => Effect.Effect<ReadonlyArray<unknown>, ComputerUseDriverError>;
  readonly callTool: (
    name: string,
    args: Record<string, unknown>,
  ) => Effect.Effect<unknown, ComputerUseDriverError>;
  readonly close: () => Effect.Effect<void>;
}

type RpcResult = Record<string, unknown> | undefined;
type PendingRequest = Deferred.Deferred<RpcResult, ComputerUseDriverError>;
interface RunningDriver {
  readonly process: DriverProcess;
  readonly scope: Scope.Closeable;
}

// Discovery and launch are slow: a cold app scan or a cold app start can take
// well over the default limit.
const DEFAULT_TOOL_TIMEOUTS_MS: Readonly<Record<string, number>> = {
  list_apps: 60_000,
  launch_app: 60_000,
};

const decodeJson = Schema.decodeUnknownEffect(Schema.UnknownFromJsonString);
const encodeJson = Schema.encodeUnknownEffect(Schema.UnknownFromJsonString);

const startFailureMessage = (command: string, error: ComputerUseProcessError): string =>
  error.code === "ENOENT"
    ? `Could not start computer-use driver: Cua Driver is missing ('${command}' was not found). Reinstall Sparky to restore the bundled Cua Driver, or set SPARKY_CUA_DRIVER_PATH to an installed cua-driver.exe.`
    : `Could not start computer-use driver '${command}': ${error.message}`;

export function makeComputerUseDriver(options: ComputerUseDriverOptions): ComputerUseDriver {
  const timeoutMs = options.requestTimeoutMs ?? 30_000;
  const toolTimeoutsMs = { ...DEFAULT_TOOL_TIMEOUTS_MS, ...options.toolTimeoutsMs };
  const queue = Semaphore.makeUnsafe(1);
  const pending = new Map<number, PendingRequest>();
  let running: RunningDriver | undefined;
  let nextId = 1;

  const limitFor = (method: string, params: Record<string, unknown>): number => {
    if (method !== "tools/call" || typeof params.name !== "string") return timeoutMs;
    return toolTimeoutsMs[params.name] ?? timeoutMs;
  };

  const failAll = (error: ComputerUseDriverError) =>
    Effect.gen(function* () {
      const entries = [...pending.values()];
      pending.clear();
      for (const deferred of entries) {
        yield* Deferred.fail(deferred, error);
      }
    });

  const stop = (current: RunningDriver) => Scope.close(current.scope, Exit.void);

  const writeLine = (current: RunningDriver, payload: Record<string, unknown>) =>
    encodeJson(payload).pipe(
      Effect.mapError(
        () =>
          new ComputerUseDriverError({
            message: "Computer-use driver request could not be encoded.",
          }),
      ),
      Effect.flatMap((json) => Effect.sync(() => current.process.write(`${json}\n`))),
    );

  const handleLine = (line: string) =>
    Effect.gen(function* () {
      const parsed = yield* decodeJson(line).pipe(Effect.catch(() => Effect.succeed(undefined)));
      if (typeof parsed !== "object" || parsed === null) return;
      const message = parsed as {
        readonly id?: unknown;
        readonly result?: Record<string, unknown>;
        readonly error?: { readonly message?: string };
      };
      if (typeof message.id !== "number") return;
      const deferred = pending.get(message.id);
      if (!deferred) return;
      pending.delete(message.id);
      if (message.error) {
        yield* Deferred.fail(
          deferred,
          new ComputerUseDriverError({
            message: message.error.message ?? "Computer-use driver error.",
          }),
        );
      } else {
        yield* Deferred.succeed(deferred, message.result);
      }
    });

  /** A process that was already replaced or stopped has had its requests failed by whoever replaced it. */
  const onGone = (current: RunningDriver, message: string) =>
    Effect.gen(function* () {
      if (running !== current) return;
      running = undefined;
      yield* failAll(new ComputerUseDriverError({ message }));
    });

  const onTimeout = (
    id: number,
    current: RunningDriver,
    method: string,
    params: Record<string, unknown>,
    limitMs: number,
  ) =>
    Effect.gen(function* () {
      pending.delete(id);
      const what = method === "tools/call" ? String(params.name) : method;
      // The driver is stuck on this request. Restart it so later calls are not
      // queued behind it.
      if (running === current) running = undefined;
      yield* failAll(new ComputerUseDriverError({ message: "Computer-use driver restarted." }));
      yield* stop(current);
      return yield* new ComputerUseDriverError({
        message: `Computer-use driver timed out on ${what} after ${limitMs}ms. The driver was restarted, so element indexes from earlier snapshots are no longer valid; call list_windows or get_window_state before acting again.`,
      });
    });

  const request = (method: string, params: Record<string, unknown>) =>
    Effect.gen(function* () {
      const current = running;
      if (!current) {
        return yield* new ComputerUseDriverError({
          message: "Computer-use driver is not running.",
        });
      }
      const id = nextId;
      nextId += 1;
      const limitMs = limitFor(method, params);
      const deferred = yield* Deferred.make<RpcResult, ComputerUseDriverError>();
      pending.set(id, deferred);
      yield* writeLine(current, { jsonrpc: "2.0", id, method, params });
      return yield* Deferred.await(deferred).pipe(
        Effect.timeoutOrElse({
          duration: limitMs,
          orElse: () => onTimeout(id, current, method, params, limitMs),
        }),
      );
    });

  const startDriver = Effect.gen(function* () {
    const scope = yield* Scope.make();
    const driverProcess = yield* spawnDriverProcess({
      command: options.command,
      args: [...(options.args ?? ["mcp"])],
      env: options.env ?? process.env,
    }).pipe(
      Scope.provide(scope),
      Effect.mapError(
        (error) =>
          new ComputerUseDriverError({ message: startFailureMessage(options.command, error) }),
      ),
      Effect.onError(() => Scope.close(scope, Exit.void)),
    );
    const current: RunningDriver = { process: driverProcess, scope };
    running = current;
    yield* driverProcess.stderr.pipe(Stream.runDrain, Effect.forkIn(scope));
    yield* driverProcess.stdoutLines.pipe(Stream.runForEach(handleLine), Effect.forkIn(scope));
    yield* driverProcess.exited.pipe(
      Effect.matchEffect({
        onFailure: (error) => onGone(current, startFailureMessage(options.command, error)),
        onSuccess: () => onGone(current, "Computer-use driver exited."),
      }),
      Effect.forkIn(scope),
    );
    yield* request("initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "Sparky", version: "1.0.0" },
    });
    yield* writeLine(current, { jsonrpc: "2.0", method: "notifications/initialized" });
  });

  /** Starts the driver if it is not running. A failed start leaves nothing running. */
  const ensure = Effect.suspend(() =>
    running === undefined
      ? startDriver.pipe(
          Effect.onError(() =>
            Effect.suspend(() => {
              const current = running;
              running = undefined;
              return current ? stop(current) : Effect.void;
            }),
          ),
        )
      : Effect.void,
  );

  return {
    listTools: () =>
      queue.withPermits(1)(
        Effect.gen(function* () {
          yield* ensure;
          const tools: unknown[] = [];
          let cursor: string | undefined;
          for (let page = 0; page < 50; page += 1) {
            const result = yield* request("tools/list", cursor ? { cursor } : {});
            if (Array.isArray(result?.tools)) tools.push(...result.tools);
            if (typeof result?.nextCursor !== "string" || !result.nextCursor) return tools;
            cursor = result.nextCursor;
          }
          return yield* new ComputerUseDriverError({
            message: "Computer-use driver returned too many tool pages.",
          });
        }),
      ),
    callTool: (name, args) =>
      queue.withPermits(1)(
        Effect.gen(function* () {
          yield* ensure;
          const result = yield* request("tools/call", { name, arguments: args });
          return result ?? null;
        }),
      ),
    close: () =>
      Effect.gen(function* () {
        const current = running;
        running = undefined;
        yield* failAll(new ComputerUseDriverError({ message: "Computer-use driver closed." }));
        if (current) yield* stop(current);
      }),
  };
}

const DEFAULT_COMMAND = "cua-driver";

let shared: { readonly command: string; readonly driver: ComputerUseDriver } | undefined;

/** Shared driver for the desktop session. Restarts if the configured binary changes. */
export const getSharedComputerUseDriver = (
  environment: NodeJS.ProcessEnv = process.env,
): Effect.Effect<ComputerUseDriver> =>
  Effect.suspend(() => {
    const command = environment.SPARKY_CUA_DRIVER_PATH?.trim() || DEFAULT_COMMAND;
    const previous = shared && shared.command !== command ? shared.driver : undefined;
    if (previous) shared = undefined;
    shared ??= { command, driver: makeComputerUseDriver({ command, env: environment }) };
    const current = shared.driver;
    return (previous ? previous.close() : Effect.void).pipe(Effect.as(current));
  });

export const closeSharedComputerUseDriver = (): Effect.Effect<void> =>
  Effect.suspend(() => {
    const driver = shared?.driver;
    shared = undefined;
    return driver ? driver.close() : Effect.void;
  });
