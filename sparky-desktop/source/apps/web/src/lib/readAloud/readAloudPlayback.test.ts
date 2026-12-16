import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("~/env", () => ({ isElectron: true }));
vi.mock("~/environments/primary/httpLayer", () => ({
  isSameOriginBrowserPrimary: () => true,
}));
vi.mock("~/environments/primary/target", () => ({}));

let received: ArrayBuffer[];
let decoded: number[][];
let started: ReturnType<typeof vi.fn>;

class TestAudioContext {
  readonly state = "running";
  readonly destination = {};

  async decodeAudioData(data: ArrayBuffer): Promise<object> {
    received.push(data);
    const transferred = structuredClone(data, { transfer: [data] });
    const samples = [...new Uint8Array(transferred)];
    decoded.push(samples);
    if (samples[0] === 255) throw new Error("Bad audio");
    return {};
  }

  createBufferSource() {
    return {
      start: started,
      stop: vi.fn(),
      connect: vi.fn(),
      disconnect: vi.fn(),
      onended: null,
    };
  }
}

describe("playSpeech buffer ownership", () => {
  beforeEach(() => {
    received = [];
    decoded = [];
    started = vi.fn();
    vi.resetModules();
    vi.stubGlobal("AudioContext", TestAudioContext);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("keeps the original bytes available by default", async () => {
    const { playSpeech } = await import("./readAloudClient");
    const wav = Uint8Array.of(1, 2, 3, 4).buffer;
    const stop = playSpeech(wav, vi.fn());

    expect(received[0]).not.toBe(wav);
    expect(decoded).toEqual([[1, 2, 3, 4]]);
    expect(new Uint8Array(wav)).toEqual(Uint8Array.of(1, 2, 3, 4));
    await vi.waitFor(() => expect(started).toHaveBeenCalledOnce());
    stop();
  });

  it("passes the exact owned bytes without a copy and retains playback callbacks", async () => {
    const { playSpeech } = await import("./readAloudClient");
    const wav = Uint8Array.of(1, 2, 3, 4).buffer;
    const onEnd = vi.fn();
    const onError = vi.fn();
    const stop = playSpeech(wav, onEnd, onError, { consumeWav: true });

    expect(received[0]).toBe(wav);
    expect(wav.byteLength).toBe(0);
    expect(decoded).toEqual([[1, 2, 3, 4]]);
    await vi.waitFor(() => expect(started).toHaveBeenCalledOnce());
    stop();
    stop();
    expect(onEnd).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();
  });

  it("continues reporting decode failures in owned mode", async () => {
    const { playSpeech } = await import("./readAloudClient");
    const wav = Uint8Array.of(255).buffer;
    const onEnd = vi.fn();
    const onError = vi.fn();
    playSpeech(wav, onEnd, onError, { consumeWav: true });

    await vi.waitFor(() => expect(onError).toHaveBeenCalledExactlyOnceWith("Bad audio"));
    expect(onEnd).toHaveBeenCalledOnce();
    expect(started).not.toHaveBeenCalled();
  });
});
