import { describe, expect, it } from "vite-plus/test";

import { encodeReadAloudWave } from "./encodeReadAloudWave";
import { limited, wav } from "./tinyVoca/text.js";
import { insertSilenceAt } from "./voiceOptions";

function previousWave(chunks: readonly Float32Array[], sampleRate: number) {
  const whole = new Float32Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    whole.set(chunk, offset);
    offset += chunk.length;
  }
  return new Uint8Array(wav(limited(whole), sampleRate));
}

describe("encodeReadAloudWave", () => {
  it("matches the tiny-voca converter across several chunking and global-limit cases", () => {
    for (const amplitude of [0, 0.4, 0.99, 1.1, 1.7]) {
      const samples = Float32Array.from(
        { length: 3100 },
        (_, index) => Math.sin(index * 0.211) * amplitude,
      );
      const chunks = [
        samples.subarray(0, 63),
        new Float32Array(0),
        insertSilenceAt(samples.subarray(63, 1000), [0, 7, 500], 4),
        samples.subarray(1000),
      ];
      expect(new Uint8Array(encodeReadAloudWave(chunks, 24_000))).toEqual(
        previousWave(chunks, 24_000),
      );
    }
  });

  it("keeps RIFF sizes and PCM sampling metadata for empty audio", () => {
    const actual = encodeReadAloudWave([], 48_000);
    expect(new Uint8Array(actual)).toEqual(previousWave([], 48_000));
    expect(actual.byteLength).toBe(44);
  });

  it("preserves the byte result for non-finite samples without editing the input", () => {
    const samples = new Float32Array([1.2, -1.9, Number.NaN, 0, Number.POSITIVE_INFINITY]);
    const expected = previousWave([samples], 22_050);
    expect(new Uint8Array(encodeReadAloudWave([samples], 22_050))).toEqual(expected);
    expect(samples).toEqual(new Float32Array([1.2, -1.9, Number.NaN, 0, Number.POSITIVE_INFINITY]));
  });
});
