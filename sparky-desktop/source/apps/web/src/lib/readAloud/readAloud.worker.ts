/**
 * Runs the tiny-voca speech model off the UI thread.
 *
 * Messages:
 * - `load`: parse the model file bytes and build the phonemizer and the voice model.
 * - `speak`: turn text into one WAV file (24 kHz mono, 16-bit).
 */
import { fromGGUF } from "./tinyVoca/dizione/engine.js";
import { utterancesOf, limited, wav } from "./tinyVoca/text.js";
import { readGGUF, TinyVoca } from "./tinyVoca/tiny-voca.js";

export const READ_ALOUD_VOICE = "F2";
const TOKEN_SLACK = 12;

export type ReadAloudRequest =
  | { readonly type: "load"; readonly id: number; readonly model: ArrayBuffer }
  | { readonly type: "speak"; readonly id: number; readonly text: string };

export type ReadAloudResponse =
  | { readonly id: number; readonly ok: true; readonly wav?: ArrayBuffer }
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

async function speak(text: string): Promise<ArrayBuffer> {
  if (!engine) {
    throw new Error("The speech model is not loaded.");
  }
  const { voca, phonemizer } = await engine;
  const utterances = utterancesOf(text, phonemizer, voca.config.max_tokens - TOKEN_SLACK);
  if (utterances.length === 0) {
    throw new Error("There is nothing to read in this message.");
  }

  const chunks = utterances.map(
    // tiny-voca.js is untyped JS (allowJs infers `voice: number` from its default); it accepts voice names at runtime.
    ({ ids, stress }, seed) =>
      voca.synthesize(ids, stress, { voice: READ_ALOUD_VOICE as unknown as number, seed }).audio,
  );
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
      () => scope.postMessage({ id: request.id, ok: true }),
      (error: unknown) => {
        engine = null;
        scope.postMessage({ id: request.id, ok: false, error: errorMessage(error) });
      },
    );
    return;
  }

  speak(request.text).then(
    (bytes) => scope.postMessage({ id: request.id, ok: true, wav: bytes }),
    (error: unknown) => scope.postMessage({ id: request.id, ok: false, error: errorMessage(error) }),
  );
});

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Speech synthesis failed.";
}
