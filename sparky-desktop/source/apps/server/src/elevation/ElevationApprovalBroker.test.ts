import { it } from "@effect/vitest";
import { ElevationRequestNotFoundError, type ElevationStreamEvent } from "@sparky/contracts";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Stream from "effect/Stream";
import { describe, expect } from "vite-plus/test";

import * as ElevationApprovalBroker from "./ElevationApprovalBroker.ts";

const request = {
  file: "C:\Windows\System32\sc.exe",
  arguments: ["query", "Spooler"],
  reason: "Check the print spooler",
};

const requestIdOf = (event: ElevationStreamEvent | undefined): string => {
  if (event?.type !== "requested") throw new Error("expected a requested event");
  return event.request.requestId;
};

/** Subscribes and collects the first `count` events in a child fiber. */
const collectEvents = (count: number) =>
  Effect.gen(function* () {
    const broker = yield* ElevationApprovalBroker.ElevationApprovalBroker;
    const stream = yield* broker.subscribe;
    const fiber = yield* Effect.forkChild(
      Stream.runCollect(Stream.take(stream, count)).pipe(
        Effect.map((events) => Array.from(events)),
      ),
    );
    // Give the child fiber a moment to register its listener before requests are made.
    yield* Effect.sleep("20 millis");
    return fiber;
  });

describe("ElevationApprovalBroker", () => {
  it.live("fails fast with no_ui when no client is subscribed", () =>
    Effect.gen(function* () {
      const broker = yield* ElevationApprovalBroker.ElevationApprovalBroker;
      expect(yield* broker.requestApproval(request)).toBe("no_ui");
    }).pipe(Effect.provide(ElevationApprovalBroker.layer)),
  );

  it.live("pushes the request to a subscriber and resolves approve", () =>
    Effect.gen(function* () {
      const broker = yield* ElevationApprovalBroker.ElevationApprovalBroker;
      const events = yield* collectEvents(1);
      const pending = yield* Effect.forkChild(broker.requestApproval(request));

      const [requested] = yield* Fiber.join(events);
      expect(requested).toMatchObject({
        type: "requested",
        request: { file: request.file, arguments: request.arguments, reason: request.reason },
      });
      yield* broker.respond({ requestId: requestIdOf(requested), decision: "approve" });

      expect(yield* Fiber.join(pending)).toBe("approved");
    }).pipe(Effect.provide(ElevationApprovalBroker.layer)),
  );

  it.live("resolves declined when the user declines", () =>
    Effect.gen(function* () {
      const broker = yield* ElevationApprovalBroker.ElevationApprovalBroker;
      const events = yield* collectEvents(1);
      const pending = yield* Effect.forkChild(broker.requestApproval(request));

      const [requested] = yield* Fiber.join(events);
      yield* broker.respond({ requestId: requestIdOf(requested), decision: "decline" });

      expect(yield* Fiber.join(pending)).toBe("declined");
    }).pipe(Effect.provide(ElevationApprovalBroker.layer)),
  );

  it.live("rejects answers to unknown or already answered requests", () =>
    Effect.gen(function* () {
      const broker = yield* ElevationApprovalBroker.ElevationApprovalBroker;
      const events = yield* collectEvents(1);
      const pending = yield* Effect.forkChild(broker.requestApproval(request));
      const [requested] = yield* Fiber.join(events);
      const requestId = requestIdOf(requested);

      yield* broker.respond({ requestId, decision: "approve" });
      expect(yield* Fiber.join(pending)).toBe("approved");

      const unknown = yield* Effect.flip(
        broker.respond({ requestId: "missing-request", decision: "approve" }),
      );
      expect(unknown).toBeInstanceOf(ElevationRequestNotFoundError);
      const answered = yield* Effect.flip(broker.respond({ requestId, decision: "approve" }));
      expect(answered).toBeInstanceOf(ElevationRequestNotFoundError);
    }).pipe(Effect.provide(ElevationApprovalBroker.layer)),
  );

  it.live("replays pending requests to a client that subscribes late", () =>
    Effect.gen(function* () {
      const broker = yield* ElevationApprovalBroker.ElevationApprovalBroker;
      const live = yield* collectEvents(1);
      const pending = yield* Effect.forkChild(broker.requestApproval(request));
      const [requested] = yield* Fiber.join(live);

      const lateEvents = yield* collectEvents(1);
      const [replayed] = yield* Fiber.join(lateEvents);
      expect(requestIdOf(replayed)).toBe(requestIdOf(requested));

      yield* broker.respond({ requestId: requestIdOf(requested), decision: "decline" });
      expect(yield* Fiber.join(pending)).toBe("declined");
    }).pipe(Effect.provide(ElevationApprovalBroker.layer)),
  );
});
