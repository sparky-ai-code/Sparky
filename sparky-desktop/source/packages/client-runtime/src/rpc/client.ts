import { ORCHESTRATION_WS_METHODS, WS_METHODS } from "@sparky/contracts";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { RpcClientError } from "effect/unstable/rpc";

import { EnvironmentSupervisor } from "../connection/supervisor.ts";
import type { WsRpcProtocolClient } from "../rpc/protocol.ts";
import type { RpcSession } from "../rpc/session.ts";

export class EnvironmentRpcUnavailableError extends Schema.TaggedErrorClass<EnvironmentRpcUnavailableError>()(
  "EnvironmentRpcUnavailableError",
  {
    environmentId: Schema.String,
    message: Schema.String,
  },
) {}

export interface EnvironmentRpcRequestObservation {
  readonly environmentId: string;
  readonly method: string;
}

export class EnvironmentRpcRequestObserver extends Context.Reference<{
  readonly observe: (
    request: EnvironmentRpcRequestObservation,
  ) => Effect.Effect<Effect.Effect<void>>;
}>("@sparky/client-runtime/rpc/EnvironmentRpcRequestObserver", {
  defaultValue: () => ({
    observe: () => Effect.succeed(Effect.void),
  }),
}) {}

export type EnvironmentRpcTag = keyof WsRpcProtocolClient & string;
type RpcMethod<TTag extends EnvironmentRpcTag> = WsRpcProtocolClient[TTag];

export type EnvironmentSubscriptionRpcTag =
  | typeof ORCHESTRATION_WS_METHODS.subscribeShell
  | typeof ORCHESTRATION_WS_METHODS.subscribeThread
  | typeof WS_METHODS.subscribeAuthAccess
  | typeof WS_METHODS.subscribeServerConfig
  | typeof WS_METHODS.subscribeServerLifecycle
  | typeof WS_METHODS.subscribeTerminalEvents
  | typeof WS_METHODS.subscribeTerminalMetadata
  | typeof WS_METHODS.subscribePreviewEvents
  | typeof WS_METHODS.subscribeDiscoveredLocalServers
  | typeof WS_METHODS.previewAutomationConnect
  | typeof WS_METHODS.subscribeVcsStatus
  | typeof WS_METHODS.subscribeCommanderGroupEvents
  | typeof WS_METHODS.terminalAttach;

export type EnvironmentStreamCommandRpcTag =
  | typeof WS_METHODS.cloudInstallRelayClient
  | typeof WS_METHODS.gitRunStackedAction;

export type EnvironmentStreamRpcTag =
  | EnvironmentSubscriptionRpcTag
  | EnvironmentStreamCommandRpcTag;

export type EnvironmentUnaryRpcTag = Exclude<EnvironmentRpcTag, EnvironmentStreamRpcTag>;
const isRpcClientError = Schema.is(RpcClientError.RpcClientError);

export type EnvironmentRpcInput<TTag extends EnvironmentRpcTag> = Parameters<RpcMethod<TTag>>[0];

export type EnvironmentRpcSuccess<TTag extends EnvironmentUnaryRpcTag> =
  RpcMethod<TTag> extends (input: any, options?: any) => Effect.Effect<infer A, any, any>
    ? A
    : never;

export type EnvironmentRpcFailure<TTag extends EnvironmentUnaryRpcTag> =
  RpcMethod<TTag> extends (input: any, options?: any) => Effect.Effect<any, infer E, any>
    ? E
    : never;

export type EnvironmentRpcStreamValue<TTag extends EnvironmentStreamRpcTag> =
  RpcMethod<TTag> extends (input: any, options?: any) => Stream.Stream<infer A, any, any>
    ? A
    : never;

export type EnvironmentRpcStreamFailure<TTag extends EnvironmentStreamRpcTag> =
  RpcMethod<TTag> extends (input: any, options?: any) => Stream.Stream<any, infer E, any>
    ? E
    : never;

const currentSession = Effect.fn("EnvironmentRpc.currentSession")(function* () {
  const supervisor = yield* EnvironmentSupervisor;
  const session = yield* SubscriptionRef.get(supervisor.session);
  if (Option.isSome(session)) {
    return session.value;
  }

  const unavailable = (message: string) =>
    new EnvironmentRpcUnavailableError({
      environmentId: supervisor.target.environmentId,
      message,
    });

  // Wait through brief reconnects, but never leave mutations hanging forever:
  // stop immediately on intentional disconnect/offline/blocked states, and
  // bound the wait if connection setup never produces an RPC session.
  const awaitSession = SubscriptionRef.changes(supervisor.session).pipe(
    Stream.filterMap((next) =>
      Option.match(next, {
        onNone: () => Result.failVoid,
        onSome: (value) => Result.succeed(value),
      }),
    ),
    Stream.runHead,
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.fail(unavailable(`${supervisor.target.label} is not connected.`)),
        onSome: Effect.succeed,
      }),
    ),
  );
  const awaitUnavailableState = SubscriptionRef.changes(supervisor.state).pipe(
    Stream.filter(
      (state) => !state.desired || state.phase === "offline" || state.phase === "blocked",
    ),
    Stream.runHead,
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.fail(unavailable(`${supervisor.target.label} is not connected.`)),
        onSome: (state) =>
          Effect.fail(
            unavailable(
              state.lastFailure?.message ??
                (state.phase === "offline"
                  ? `${supervisor.target.label} is offline.`
                  : `${supervisor.target.label} is not connected.`),
            ),
          ),
      }),
    ),
  );

  return yield* Effect.raceFirst(awaitSession, awaitUnavailableState).pipe(
    Effect.timeoutOrElse({
      duration: "20 seconds",
      orElse: () =>
        Effect.fail(
          unavailable(`${supervisor.target.label} did not connect within 20 seconds.`),
        ),
    }),
  );
});

export const request = Effect.fn("EnvironmentRpc.request")(function* <
  TTag extends EnvironmentUnaryRpcTag,
>(tag: TTag, input: EnvironmentRpcInput<TTag>) {
  const supervisor = yield* EnvironmentSupervisor;
  yield* Effect.annotateCurrentSpan({
    "environment.id": supervisor.target.environmentId,
    "rpc.method": tag,
  });
  const session = yield* currentSession();
  const observer = yield* EnvironmentRpcRequestObserver;
  const method = session.client[tag] as (
    input: EnvironmentRpcInput<TTag>,
  ) => Effect.Effect<EnvironmentRpcSuccess<TTag>, EnvironmentRpcFailure<TTag>>;
  const completeObservation = yield* observer.observe({
    environmentId: supervisor.target.environmentId,
    method: tag,
  });
  return yield* Effect.raceFirst(
    method(input),
    session.closed.pipe(
      Effect.mapError(
        (error) =>
          new EnvironmentRpcUnavailableError({
            environmentId: supervisor.target.environmentId,
            message: error.message,
          }),
      ),
    ),
  ).pipe(Effect.ensuring(completeObservation));
});

export function runStream<TTag extends EnvironmentStreamCommandRpcTag>(
  tag: TTag,
  input: EnvironmentRpcInput<TTag>,
): Stream.Stream<
  EnvironmentRpcStreamValue<TTag>,
  EnvironmentRpcStreamFailure<TTag> | EnvironmentRpcUnavailableError,
  EnvironmentSupervisor
> {
  return Stream.unwrap(
    currentSession().pipe(
      Effect.map((session) => {
        const method = session.client[tag] as (
          input: EnvironmentRpcInput<TTag>,
        ) => Stream.Stream<EnvironmentRpcStreamValue<TTag>, EnvironmentRpcStreamFailure<TTag>>;
        return method(input);
      }),
    ),
  ).pipe(
    Stream.withSpan("EnvironmentRpc.runStream", {
      attributes: { "rpc.method": tag },
    }),
  );
}

/**
 * Bounded in-session reconnect for a subscription whose shared RPC session can
 * stay up while one stream fails. After `maxTransportRetries` consecutive
 * attempts that deliver nothing, the subscription stops retrying and waits for
 * the session itself to change (a full socket reconnect).
 */
export interface TransportRetryOptions {
  readonly retryTransportFailureAfter: Duration.Input;
  readonly maxTransportRetries: number;
}

interface SubscriptionOptions<TTag extends EnvironmentSubscriptionRpcTag> {
  readonly onExpectedFailure?: (
    cause: Cause.Cause<EnvironmentRpcStreamFailure<TTag>>,
  ) => Effect.Effect<void, never, never>;
  readonly retryExpectedFailureAfter?: Duration.Input;
  /** A failed subscription need not mean its shared session was closed. */
  readonly retryTransportFailureAfter?: Duration.Input;
  /**
   * Caps consecutive transport-failure retries that deliver no value. Requires
   * `retryTransportFailureAfter`; unset keeps retrying indefinitely.
   */
  readonly maxTransportRetries?: number;
  /** A durable subscription that completes normally also needs a new attempt. */
  readonly retryUnexpectedCompletionAfter?: Duration.Input;
  readonly onTransportFailure?: (
    cause: Cause.Cause<EnvironmentRpcStreamFailure<TTag>>,
  ) => Effect.Effect<void, never, never>;
  readonly resubscribe?: Stream.Stream<unknown, never, never>;
}

export function subscribeDynamic<TTag extends EnvironmentSubscriptionRpcTag>(
  tag: TTag,
  makeInput: (session: RpcSession) => Effect.Effect<EnvironmentRpcInput<TTag>>,
  options?: SubscriptionOptions<TTag>,
): Stream.Stream<
  EnvironmentRpcStreamValue<TTag>,
  EnvironmentRpcStreamFailure<TTag>,
  EnvironmentSupervisor
> {
  return Stream.unwrap(
    EnvironmentSupervisor.pipe(
      Effect.map((supervisor) => {
        const sessionChanges = SubscriptionRef.changes(supervisor.session);
        const sessions =
          options?.resubscribe === undefined
            ? sessionChanges
            : Stream.merge(
                sessionChanges,
                options.resubscribe.pipe(
                  Stream.mapEffect(() => SubscriptionRef.get(supervisor.session)),
                ),
              );
        return sessions.pipe(
          Stream.switchMap(
            Option.match({
              onNone: () => Stream.empty,
              onSome: (session) => {
                const method = session.client[tag] as (
                  input: EnvironmentRpcInput<TTag>,
                ) => Stream.Stream<
                  EnvironmentRpcStreamValue<TTag>,
                  EnvironmentRpcStreamFailure<TTag>
                >;
                // `consecutiveFailures` counts attempts that ended without delivering a value.
                const subscribeToSession = (
                  consecutiveFailures = 0,
                ): Stream.Stream<
                  EnvironmentRpcStreamValue<TTag>,
                  EnvironmentRpcStreamFailure<TTag>
                > => {
                  // Per attempt: any delivered value proves this stream is healthy.
                  const progress = { delivered: false };
                  return Stream.suspend(() =>
                    Stream.unwrap(
                      makeInput(session).pipe(
                        Effect.map((input) =>
                          method(input).pipe(
                            Stream.tap(() =>
                              Effect.sync(() => {
                                progress.delivered = true;
                              }),
                            ),
                            // A cleanly completed server stream can leave this
                            // subscription dormant while the shared RPC socket
                            // stays connected. Only enable this for subscriptions
                            // intended to live for the whole session.
                            Stream.concat(
                              options?.retryUnexpectedCompletionAfter === undefined
                                ? Stream.empty
                                : Stream.fromEffect(
                                    Effect.sleep(options.retryUnexpectedCompletionAfter),
                                  ).pipe(
                                    Stream.drain,
                                    Stream.concat(subscribeToSession()),
                                  ),
                            ),
                            Stream.catchCause((cause) => {
                              const hasOnlyExpectedFailures =
                                cause.reasons.length > 0 &&
                                cause.reasons.every((reason) => reason._tag === "Fail");
                              const isTransportFailure =
                                hasOnlyExpectedFailures &&
                                cause.reasons.every(
                                  (reason) =>
                                    reason._tag === "Fail" && isRpcClientError(reason.error),
                                );
                              if (isTransportFailure) {
                                const handled = Stream.fromEffect(
                                  Effect.logWarning(
                                    "Durable RPC subscription lost its transport; awaiting recovery.",
                                    {
                                      cause: Cause.pretty(cause),
                                      method: tag,
                                      environmentId: supervisor.target.environmentId,
                                    },
                                  ).pipe(
                                    Effect.andThen(
                                      options?.onTransportFailure?.(cause) ?? Effect.void,
                                    ),
                                  ),
                                ).pipe(Stream.drain);
                                if (options?.retryTransportFailureAfter === undefined) {
                                  return handled;
                                }
                                const failures = progress.delivered ? 1 : consecutiveFailures + 1;
                                const budget = options.maxTransportRetries;
                                if (budget !== undefined && failures > budget) {
                                  // Stop retrying this session. Staying open (without
                                  // failing) lets the outer switchMap restart the
                                  // subscription when the shared session changes.
                                  return handled.pipe(
                                    Stream.concat(
                                      Stream.fromEffect(
                                        Effect.logWarning(
                                          "Durable RPC subscription exhausted its transport retries; awaiting a new session.",
                                          {
                                            method: tag,
                                            environmentId: supervisor.target.environmentId,
                                            maxTransportRetries: budget,
                                          },
                                        ),
                                      ).pipe(Stream.drain),
                                    ),
                                    Stream.concat(Stream.never),
                                  );
                                }
                                return handled.pipe(
                                  Stream.concat(
                                    Stream.fromEffect(
                                      Effect.sleep(options.retryTransportFailureAfter),
                                    ).pipe(Stream.drain),
                                  ),
                                  Stream.concat(subscribeToSession(failures)),
                                );
                              }
                              if (
                                hasOnlyExpectedFailures &&
                                options?.onExpectedFailure !== undefined
                              ) {
                                const handled = Stream.fromEffect(
                                  options.onExpectedFailure(cause),
                                ).pipe(Stream.drain);
                                if (options.retryExpectedFailureAfter === undefined) {
                                  return handled;
                                }
                                return handled.pipe(
                                  Stream.concat(
                                    Stream.fromEffect(
                                      Effect.sleep(options.retryExpectedFailureAfter),
                                    ).pipe(Stream.drain),
                                  ),
                                  Stream.concat(subscribeToSession()),
                                );
                              }
                              return Stream.failCause(cause);
                            }),
                          ),
                        ),
                      ),
                    ),
                  );
                };
                return subscribeToSession();
              },
            }),
          ),
        );
      }),
    ),
  ).pipe(
    Stream.withSpan("EnvironmentRpc.subscribe", {
      attributes: { "rpc.method": tag },
    }),
  );
}

export function subscribe<TTag extends EnvironmentSubscriptionRpcTag>(
  tag: TTag,
  input: EnvironmentRpcInput<TTag>,
  options?: SubscriptionOptions<TTag>,
): Stream.Stream<
  EnvironmentRpcStreamValue<TTag>,
  EnvironmentRpcStreamFailure<TTag>,
  EnvironmentSupervisor
> {
  return subscribeDynamic(tag, () => Effect.succeed(input), options);
}

export const config = Effect.gen(function* () {
  const session = yield* currentSession();
  return yield* session.initialConfig;
}).pipe(Effect.withSpan("EnvironmentRpc.config"));
