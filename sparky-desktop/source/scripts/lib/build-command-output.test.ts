import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";

import { collectCommandOutputTail } from "./build-command-output.ts";

const encoder = new TextEncoder();

describe("collectCommandOutputTail", () => {
  it.effect("keeps the exact existing UTF-16 tail across many flush boundaries", () =>
    Effect.gen(function* () {
      const chunks = Array.from({ length: 1800 }, (_, index) =>
        index % 13 === 0 ? `${index}:🌍${"λ".repeat(46)}` : `${index}:a ${"b".repeat(index % 85)}`,
      );
      const stream = Stream.fromIterable(chunks.map((chunk) => encoder.encode(chunk)));
      const expected = chunks.join("").slice(-20_000);
      const collect = collectCommandOutputTail(stream);
      assert.strictEqual(yield* collect, expected);
      assert.strictEqual(yield* collect, expected);
    }),
  );

  it.effect("discards earlier text when a giant chunk and one final line arrive", () =>
    Effect.gen(function* () {
      const chunks = ["extra", "01234".repeat(6000), "final text"];
      assert.strictEqual(
        yield* collectCommandOutputTail(
          Stream.make(...chunks.map((chunk) => encoder.encode(chunk))),
        ),
        chunks.join("").slice(-20_000),
      );
    }),
  );

  it.effect("forwards all verbose text in order, including multibyte boundary splits", () =>
    Effect.gen(function* () {
      const input = "start 🌍 mid\n" + "body\n".repeat(6_000) + "tail";
      const bytes = encoder.encode(input);
      const seen: string[] = [];
      const result = yield* collectCommandOutputTail(
        Stream.make(bytes.subarray(0, 9), bytes.subarray(9, 120), bytes.subarray(120)),
        (chunk) => seen.push(chunk),
      );
      assert.strictEqual(seen.join(""), input);
      assert.strictEqual(result, input.slice(-20_000));
    }),
  );

  it.effect("preserves failures from the source stream", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(collectCommandOutputTail(Stream.fail("worker exited")));
      assert.strictEqual(error, "worker exited");
    }),
  );
});
