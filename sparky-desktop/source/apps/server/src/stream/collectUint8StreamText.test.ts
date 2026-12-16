import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";

import { collectUint8StreamText } from "./collectUint8StreamText.ts";

const encoder = new TextEncoder();

describe("collectUint8StreamText", () => {
  it.effect("collects Uint8Array chunks into decoded text", () =>
    Effect.gen(function* () {
      const result = yield* collectUint8StreamText({
        stream: Stream.make(encoder.encode("hello "), encoder.encode("world")),
      });

      assert.deepStrictEqual(result, {
        text: "hello world",
        bytes: 11,
        truncated: false,
      });
    }),
  );

  it.effect("decodes only the received byte view and preserves the BOM", () =>
    Effect.gen(function* () {
      const backing = encoder.encode("not part of the view\uFEFFHello 🌍trailing bytes");
      const offset = encoder.encode("not part of the view").byteLength;
      const byteLength = encoder.encode("\uFEFFHello 🌍").byteLength;
      const view = backing.subarray(offset, offset + byteLength);

      for (const chunk of [view, Buffer.from(backing).subarray(offset, offset + byteLength)]) {
        const result = yield* collectUint8StreamText({ stream: Stream.make(chunk) });
        assert.deepStrictEqual(result, {
          text: "\uFEFFHello 🌍",
          bytes: byteLength,
          truncated: false,
        });
      }
    }),
  );

  it.effect("decodes code points across chunk boundaries", () =>
    Effect.gen(function* () {
      const data = encoder.encode("A 🌍 Z");
      const collect = collectUint8StreamText({
        stream: Stream.make(data.subarray(0, 4), data.subarray(4)),
      });
      const result = { text: "A 🌍 Z", bytes: 8, truncated: false };
      assert.deepStrictEqual(yield* collect, result);
      assert.deepStrictEqual(yield* collect, result);
    }),
  );

  it.effect("marks a byte-truncated UTF-8 sequence and drains later chunks", () =>
    Effect.gen(function* () {
      let drained = 0;
      const result = yield* collectUint8StreamText({
        stream: Stream.make("A🌍", "discard me", "discard me too").pipe(
          Stream.mapEffect((text) =>
            Effect.sync(() => {
              drained += 1;
              return encoder.encode(text);
            }),
          ),
        ),
        maxBytes: 3,
        truncatedMarker: "[truncated]",
      });
      assert.deepStrictEqual(result, { text: "A�[truncated]", bytes: 3, truncated: true });
      assert.strictEqual(drained, 3);
    }),
  );

  it.effect("distinguishes an exact cap from extra bytes", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(
        yield* collectUint8StreamText({ stream: Stream.make(encoder.encode("xy")), maxBytes: 2 }),
        { text: "xy", bytes: 2, truncated: false },
      );
      assert.deepStrictEqual(
        yield* collectUint8StreamText({
          stream: Stream.make(encoder.encode("xy"), encoder.encode("z")),
          maxBytes: 2,
        }),
        { text: "xy", bytes: 2, truncated: true },
      );
    }),
  );

  it.effect("truncates by bytes and appends an optional marker once", () =>
    Effect.gen(function* () {
      const result = yield* collectUint8StreamText({
        stream: Stream.make(encoder.encode("abcdef"), encoder.encode("ghij")),
        maxBytes: 5,
        truncatedMarker: "[truncated]",
      });

      assert.deepStrictEqual(result, {
        text: "abcde[truncated]",
        bytes: 5,
        truncated: true,
      });
    }),
  );
});
