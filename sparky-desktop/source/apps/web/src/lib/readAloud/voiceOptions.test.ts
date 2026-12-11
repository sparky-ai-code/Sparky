import { describe, expect, it } from "vite-plus/test";

import {
  insertSilenceAt,
  resolveReadAloudVoice,
  sanitizeReadAloudSettings,
  wordBoundarySamples,
} from "./voiceOptions";

const LIMITS = {
  defaultVoice: "F2",
  defaultSpeed: 1,
  minSpeed: 0.5,
  maxSpeed: 2,
  defaultWordPauseMs: 0,
  maxWordPauseMs: 500,
};

describe("sanitizeReadAloudSettings", () => {
  it("returns the defaults when the settings were never saved", () => {
    const missing = { voice: undefined, speed: undefined, wordPauseMs: undefined };
    expect(sanitizeReadAloudSettings(missing, LIMITS)).toEqual({
      voice: "F2",
      speed: 1,
      wordPauseMs: 0,
    });
  });

  it("replaces non-numeric and non-finite speed or pause values with the defaults", () => {
    const nan = { voice: "M2", speed: Number.NaN, wordPauseMs: null };
    expect(sanitizeReadAloudSettings(nan, LIMITS)).toEqual({ voice: "M2", speed: 1, wordPauseMs: 0 });
    const text = { voice: "M2", speed: "fast", wordPauseMs: Infinity };
    expect(sanitizeReadAloudSettings(text, LIMITS)).toEqual({ voice: "M2", speed: 1, wordPauseMs: 0 });
  });

  it("clamps out-of-range speed and pause values into the supported range", () => {
    expect(sanitizeReadAloudSettings({ voice: "F2", speed: 9, wordPauseMs: 9000 }, LIMITS)).toEqual({
      voice: "F2",
      speed: 2,
      wordPauseMs: 500,
    });
    expect(sanitizeReadAloudSettings({ voice: "F2", speed: 0.01, wordPauseMs: -5 }, LIMITS)).toEqual({
      voice: "F2",
      speed: 0.5,
      wordPauseMs: 0,
    });
  });

  it("rounds a fractional pause to whole milliseconds", () => {
    const fractional = { voice: "F2", speed: 1, wordPauseMs: 120.6 };
    expect(sanitizeReadAloudSettings(fractional, LIMITS).wordPauseMs).toBe(121);
  });

  it("falls back to the default voice when the saved voice is empty", () => {
    expect(sanitizeReadAloudSettings({ voice: "   ", speed: 1, wordPauseMs: 0 }, LIMITS).voice).toBe("F2");
  });
});

describe("resolveReadAloudVoice", () => {
  it("keeps a requested voice the model offers", () => {
    expect(resolveReadAloudVoice(["F2", "M2"], "M2", "F2")).toBe("M2");
  });

  it("falls back to the default voice when the requested one is unknown", () => {
    expect(resolveReadAloudVoice(["M2", "F2"], "X9", "F2")).toBe("F2");
  });

  it("falls back to the first offered voice when the default is missing too", () => {
    expect(resolveReadAloudVoice(["M2"], "X9", "F2")).toBe("M2");
  });

  it("returns undefined when the model offers no voices", () => {
    expect(resolveReadAloudVoice([], "F2", "F2")).toBeUndefined();
  });
});

describe("wordBoundarySamples", () => {
  it("places each space token at the sample offset of the frames before it", () => {
    // Tokens: 0 = BOS, 1 = phone, 2 = <sp> (space id 9), 3 = phone, 4 = EOS.
    const ids = [0, 1, 9, 3, 4];
    const durations = [2, 3, 1, 4, 2];
    // Frames before token 2 = 2 + 3 = 5; hop 10 gives sample 50.
    expect(wordBoundarySamples(ids, durations, 9, 10, 1000)).toEqual([50]);
  });

  it("returns no offsets when the text has no word boundary", () => {
    expect(wordBoundarySamples([0, 1, 4], [1, 1, 1], 9, 10, 30)).toEqual([]);
  });

  it("clamps offsets to the audio length", () => {
    expect(wordBoundarySamples([9], [5], 9, 10, 20)).toEqual([0]);
    expect(wordBoundarySamples([1, 9], [5, 5], 9, 10, 20)).toEqual([20]);
  });
});

describe("insertSilenceAt", () => {
  it("returns the same audio when the gap is zero", () => {
    const audio = new Float32Array([1, 2, 3]);
    expect(insertSilenceAt(audio, [1], 0)).toBe(audio);
  });

  it("inserts zero samples at each offset", () => {
    const audio = new Float32Array([1, 2, 3, 4]);
    expect(Array.from(insertSilenceAt(audio, [1, 3], 2))).toEqual([1, 0, 0, 2, 3, 0, 0, 4]);
  });

  it("keeps the audio unchanged when there are no offsets", () => {
    const audio = new Float32Array([5, 6]);
    expect(insertSilenceAt(audio, [], 4)).toBe(audio);
  });
});
