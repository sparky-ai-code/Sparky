/**
 * Main-thread side of read-aloud: preloads the speech model in a worker,
 * synthesizes text on request, and plays the result.
 */
import { fetchPrimaryEnvironment } from "~/environments/primary/httpLayer";
import { resolvePrimaryEnvironmentHttpUrl } from "~/environments/primary/target";

import type { ReadAloudRequest, ReadAloudResponse } from "./readAloud.worker";

const MODEL_PATH = "/api/sparky/read-aloud/model";
const MODEL_FETCH_TIMEOUT_MS = 60_000;
const GGUF_MAGIC = "GGUF";

type Pending = {
  readonly resolve: (bytes: ArrayBuffer | undefined) => void;
  readonly reject: (error: Error) => void;
};

let worker: Worker | null = null;
let nextRequestId = 1;
const pending = new Map<number, Pending>();
let loading: Promise<void> | null = null;

function rejectAll(error: Error) {
  for (const entry of pending.values()) {
    entry.reject(error);
  }
  pending.clear();
}

function resetWorker(error: Error) {
  worker?.terminate();
  worker = null;
  loading = null;
  rejectAll(error);
}

function getWorker(): Worker {
  if (worker) {
    return worker;
  }
  const created = new Worker(new URL("./readAloud.worker.ts", import.meta.url), { type: "module" });
  created.addEventListener("message", (event: MessageEvent<ReadAloudResponse>) => {
    const entry = pending.get(event.data.id);
    if (!entry) {
      return;
    }
    pending.delete(event.data.id);
    if (event.data.ok) {
      entry.resolve(event.data.wav);
    } else {
      entry.reject(new Error(event.data.error));
    }
  });
  created.addEventListener("error", () => {
    resetWorker(new Error("The speech worker stopped unexpectedly."));
  });
  worker = created;
  return created;
}

function send(
  message: ReadAloudRequest,
  transfer: Transferable[] = [],
): Promise<ArrayBuffer | undefined> {
  return new Promise((resolve, reject) => {
    pending.set(message.id, { resolve, reject });
    getWorker().postMessage(message, transfer);
  });
}

/**
 * Downloads (once, via the server cache) and loads the speech model.
 * Safe to call repeatedly; a failed attempt is retried on the next call.
 */
export function preloadReadAloud(): Promise<void> {
  if (!loading) {
    loading = (async () => {
      // One deadline covers the headers and the body, so a stalled download fails
      // instead of leaving every click waiting on the same pending promise.
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), MODEL_FETCH_TIMEOUT_MS);
      try {
        const response = await fetchPrimaryEnvironment(
          resolvePrimaryEnvironmentHttpUrl(MODEL_PATH),
          { signal: controller.signal },
        );
        if (!response.ok) {
          throw new Error(`The speech model is unavailable (HTTP ${response.status}).`);
        }
        const model = await response.arrayBuffer();
        // A static host rewrites unknown paths to index.html; reject that before the worker does.
        if (new TextDecoder().decode(model.slice(0, GGUF_MAGIC.length)) !== GGUF_MAGIC) {
          throw new Error("The speech model is not available from this server.");
        }
        await send({ type: "load", id: nextRequestId++, model }, [model]);
      } catch (error: unknown) {
        if (controller.signal.aborted) {
          throw new Error("The speech model download timed out.");
        }
        throw error;
      } finally {
        clearTimeout(timer);
      }
    })().catch((error: unknown) => {
      loading = null;
      throw error instanceof Error ? error : new Error("Could not load the speech model.");
    });
  }
  return loading;
}

/** Synthesizes `text` and returns WAV file bytes. Loads the model first if needed. */
export async function synthesizeSpeech(text: string): Promise<ArrayBuffer> {
  await preloadReadAloud();
  const bytes = await send({ type: "speak", id: nextRequestId++, text });
  if (!bytes) {
    throw new Error("The speech model returned no audio.");
  }
  return bytes;
}

// Playback uses Web Audio rather than an <audio> element with a blob: URL,
// because the desktop renderer's CSP has no media-src entry for blob: URLs.
let sharedContext: AudioContext | null = null;

/**
 * Creates and resumes the audio context. Call this synchronously from the click
 * handler so browsers allow sound to start after the (slower) synthesis step.
 */
export function primeSpeechPlayback(): void {
  sharedContext ??= new AudioContext();
  if (sharedContext.state === "suspended") {
    void sharedContext.resume().catch(() => undefined);
  }
}

type Playback = { readonly stop: () => void };
let current: Playback | null = null;

/**
 * Plays WAV bytes. Starting a new playback stops the previous one.
 * Returns a function that stops this playback; `onEnd` runs once however it stops.
 * `onError` runs instead of a normal end when the audio cannot be decoded or started.
 */
export function playSpeech(
  wav: ArrayBuffer,
  onEnd: () => void,
  onError: (message: string) => void = () => undefined,
): () => void {
  current?.stop();
  primeSpeechPlayback();
  const context = sharedContext;

  let source: AudioBufferSourceNode | null = null;
  let finished = false;
  const finish = () => {
    if (finished) {
      return;
    }
    finished = true;
    if (source) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // The source had not started yet or already ended.
      }
      source.disconnect();
    }
    if (current === playback) {
      current = null;
    }
    onEnd();
  };
  const playback: Playback = { stop: finish };
  current = playback;

  void (async () => {
    try {
      if (!context) {
        throw new Error("Audio playback is not available.");
      }
      const buffer = await context.decodeAudioData(wav.slice(0));
      if (finished) {
        return;
      }
      const node = context.createBufferSource();
      node.buffer = buffer;
      node.connect(context.destination);
      node.onended = finish;
      source = node;
      node.start();
    } catch (error: unknown) {
      // A stop that raced the decode is a normal end, not a failure.
      if (finished) {
        return;
      }
      finish();
      onError(error instanceof Error ? error.message : "Audio playback failed.");
    }
  })();
  return finish;
}
