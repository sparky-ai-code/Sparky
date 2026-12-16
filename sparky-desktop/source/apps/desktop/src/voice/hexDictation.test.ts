import { describe, expect, it } from "vite-plus/test";
import { hasBundledVoice, transcribeBundledVoice, verifyVoiceInput } from "./hexDictation.ts";

describe("offline dictation input", () => {
  it("accepts only bounded 16 kHz PCM16 buffers", () => {
    expect(verifyVoiceInput(new ArrayBuffer(2))).toBe(true);
    expect(verifyVoiceInput(new ArrayBuffer(960_000))).toBe(true);
    expect(verifyVoiceInput(new ArrayBuffer(0))).toBe(false);
    expect(verifyVoiceInput(new ArrayBuffer(3))).toBe(false);
    expect(verifyVoiceInput(new ArrayBuffer(960_002))).toBe(false);
    expect(verifyVoiceInput("https://example.com/audio.wav")).toBe(false);
  });

  it("fails closed for missing packaged assets, without downloading", async () => {
    const missing = "missing-sparky-hex-test-resources";
    await expect(hasBundledVoice(missing)).resolves.toBe(false);
    await expect(transcribeBundledVoice(missing, new ArrayBuffer(2))).rejects.toThrow(
      "The bundled voice model is missing.",
    );
  });
});
