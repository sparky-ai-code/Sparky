/**
 * Runs the tiny-voca speech model off the UI thread.
 *
 * Messages:
 * - `load`: parse the model file bytes and build the phonemizer and the voice model.
 *   Replies with the voice names the model offers.
 * - `speak`: turn text into one WAV file (24 kHz mono, 16-bit) using the given voice,
 *   speed, and extra pause between words.
 */
import { fromGGUF } from "./tinyVoca/dizione/engine.js";
import { utterancesOf, limited, wav } from "./tinyVoca/text.js";
import { readGGUF, TinyVoca } from "./tinyVoca/tiny-voca.js";
import { insertSilenceAt, wordBoundarySamples } from "./voiceOptions";

const TOKEN_SLACK = 12;
const WORD_SPACE_SYMBOL = "<sp>";

export type ReadAloudVoiceOptions = {
  readonly voice: string;
  readonly speed: number;
  readonly wordPauseMs: number;
};

export type ReadAloudRequest =
  | { readonly type: "load"; readonly id: number; readonly model: ArrayBuffer }
  | {
      readonly type: "speak";
      readonly id: number;
      readonly text: string;
      readonly options: ReadAloudVoiceOptions;
    };

export type ReadAloudSuccess = {
  readonly id: number;
  readonly ok: true;
  readonly wav?: ArrayBuffer;
  readonly voices?: readonly string[];
};

export type ReadAloudResponse =
  | ReadAloudSuccess
  | { readonly id: number; readonly ok: false; readonly error: string };

type Engine = { readonly voca: TinyVoca; readonly phonemizer: Awaited<ReturnType<typeof fromGGUF>> };

const scope = self as unknown as {
  postMessage(message: ReadAloudResponse): void;
  addEventListener(type: "message", listener: (event: MessageEvent<ReadAloudRequest>) => void): void;
};

let engine: Promise<Engine> | null = null;

async function loadEngine(model: ArrayBuffer): Promise<Engine> {
  const file = readGGUF(model);
  const voca = new TinyVoca(file);
  const phonemizer = await fromGGUF(file);
  return { voca, phonemizer };
}

async function speak(text: string, options: ReadAloudVoiceOptions): Promise<ArrayBuffer> {
  if (!engine) {
    throw new Error("The speech model is not loaded.");
  }
  const { voca, phonemizer } = await engine;
  const voices: readonly string[] = voca.voices;
  const voiceIndex = voices.indexOf(options.voice);
  if (voiceIndex < 0) {
    throw new Error(`The speech model does not offer the voice "${options.voice}".`);
  }

  const utterances = utterancesOf(text, phonemizer, voca.config.max_tokens - TOKEN_SLACK);
  if (utterances.length === 0) {
    throw new Error("There is nothing to read in this message.");
  }

  const gapSamples = Math.round((voca.config.sample_rate * options.wordPauseMs) / 1000);
  const spaceId: number = voca.symbols.indexOf(WORD_SPACE_SYMBOL);
  const chunks = utterances.map(({ ids, stress }, seed) => {
    const { audio, durations } = voca.synthesize(ids, stress, {
      voice: voiceIndex,
      speed: options.speed,
      seed,
    });
    // Each word boundary is a <sp> token. Its audio offset comes from the predicted
    // frame durations, so the extra pause lands exactly between the two words.
    const offsets = wordBoundarySamples(ids, durations, spaceId, voca.config.hop, audio.length);
    return insertSilenceAt(audio, offsets, gapSamples);
  });
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const whole = new Float32Array(total);
  let at = 0;
  for (const chunk of chunks) {
    whole.set(chunk, at);
    at += chunk.length;
  }
  return wav(limited(whole), voca.config.sample_rate) as ArrayBuffer;
}

scope.addEventListener("message", (event) => {
  // A dedicated worker only hears from the page that created it, where origin is empty.
  // Reject any message that carries a different origin.
  if (event.origin && event.origin !== self.location.origin) {
    return;
  }
  const request = event.data;
  if (request.type === "load") {
    engine = loadEngine(request.model);
    engine.then(
      ({ voca }) => scope.postMessage({ id: request.id, ok: true, voices: voca.voices }),
      (error: unknown) => {
        engine = null;
        scope.postMessage({ id: request.id, ok: false, error: errorMessage(error) });
      },
    );
    return;
  }

  speak(request.text, request.options).then(
    (bytes) => scope.postMessage({ id: request.id, ok: true, wav: bytes }),
    (error: unknown) => scope.postMessage({ id: request.id, ok: false, error: errorMessage(error) }),
  );
});

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (typeof error === "string" && error) {
    return error;
  }
  return "Speech synthesis failed.";
}
