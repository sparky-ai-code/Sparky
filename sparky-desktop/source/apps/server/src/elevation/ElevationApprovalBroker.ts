import {
  type ElevationApprovalRequest,
  type ElevationDecision,
  type ElevationProgramRequest,
  type ElevationRespondInput,
  ElevationRequestNotFoundError,
  type ElevationStreamEvent,
} from "@sparky/contracts";
import * as NodeCrypto from "node:crypto";

import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Stream from "effect/Stream";

import type { ElevationApprovalOutcome } from "./elevationGate.ts";

export const ELEVATION_APPROVAL_TIMEOUT = Duration.minutes(5);

interface PendingApproval {
  readonly request: ElevationApprovalRequest;
  readonly decision: Deferred.Deferred<ElevationDecision>;
}

/**
 * Holds elevation approval requests until a connected Sparky client answers
 * them. Requests are pushed to every subscribed client. A request with no
 * subscribed client fails immediately with `no_ui` instead of waiting.
 */
export class ElevationApprovalBroker extends Context.Service<
  ElevationApprovalBroker,
  {
    readonly requestApproval: (
      request: ElevationProgramRequest,
    ) => Effect.Effect<ElevationApprovalOutcome>;
    readonly subscribe: Effect.Effect<Stream.Stream<ElevationStreamEvent>>;
    readonly respond: (
      input: ElevationRespondInput,
    ) => Effect.Effect<void, ElevationRequestNotFoundError>;
  }
>()("t3/elevation/ElevationApprovalBroker") {}

export const makeElevationApprovalBroker = Effect.gen(function* () {
  const pending = yield* Ref.make(new Map<string, PendingApproval>());
  const listeners = yield* Ref.make(new Set<Queue.Queue<ElevationStreamEvent>>());

  const broadcast = (event: ElevationStreamEvent) =>
    Effect.gen(function* () {
      const current = yield* Ref.get(listeners);
      yield* Effect.forEach(current, (queue) => Queue.offer(queue, event), { discard: true });
    });

  const removePending = (requestId: string) =>
    Effect.gen(function* () {
      const removed = yield* Ref.modify(pending, (current) => {
        if (!current.has(requestId)) return [false, current] as const;
        const next = new Map(current);
        next.delete(requestId);
        return [true, next] as const;
      });
      if (removed) yield* broadcast({ type: "resolved", requestId });
    });

  const requestApproval = (request: ElevationProgramRequest) =>
    Effect.gen(function* () {
      if ((yield* Ref.get(listeners)).size === 0) return "no_ui" as const;

      const requestId = NodeCrypto.randomUUID();
      const decision = yield* Deferred.make<ElevationDecision>();
      const now = yield* DateTime.now;
      const approval: ElevationApprovalRequest = {
        requestId,
        file: request.file,
        arguments: [...request.arguments],
        reason: request.reason,
        createdAt: DateTime.formatIso(now),
      };
      yield* Ref.update(pending, (current) =>
        new Map(current).set(requestId, { request: approval, decision }),
      );
      yield* broadcast({ type: "requested", request: approval });

      return yield* Deferred.await(decision).pipe(
        Effect.timeoutOption(ELEVATION_APPROVAL_TIMEOUT),
        Effect.map((answer): ElevationApprovalOutcome => {
          if (Option.isNone(answer)) return "timed_out";
          return answer.value === "approve" ? "approved" : "declined";
        }),
        Effect.ensuring(removePending(requestId)),
      );
    });

  const subscribe = Effect.succeed(
    Stream.unwrap(
      Effect.gen(function* () {
        // Register before reading the pending snapshot so no request is missed.
        // A request that lands in both places is harmless: clients key by requestId.
        const queue = yield* Queue.unbounded<ElevationStreamEvent>();
        yield* Ref.update(listeners, (current) => new Set(current).add(queue));
        const snapshot = Array.from((yield* Ref.get(pending)).values()).map(
          (entry): ElevationStreamEvent => ({ type: "requested", request: entry.request }),
        );
        return Stream.concat(Stream.fromIterable(snapshot), Stream.fromQueue(queue)).pipe(
          Stream.ensuring(
            Ref.update(listeners, (current) => {
              const next = new Set(current);
              next.delete(queue);
              return next;
            }),
          ),
        );
      }),
    ),
  );

  const respond = (input: ElevationRespondInput) =>
    Effect.gen(function* () {
      const entry = (yield* Ref.get(pending)).get(input.requestId);
      if (!entry) return yield* new ElevationRequestNotFoundError({ requestId: input.requestId });
      yield* Deferred.succeed(entry.decision, input.decision);
    });

  return ElevationApprovalBroker.of({
    requestApproval,
    subscribe,
    respond,
  });
});

export const layer = Layer.effect(ElevationApprovalBroker, makeElevationApprovalBroker);
