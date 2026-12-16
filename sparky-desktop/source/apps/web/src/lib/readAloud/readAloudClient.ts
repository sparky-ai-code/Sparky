/**
 * Main-thread side of read-aloud: preloads the speech model in a worker,
 * synthesizes text on request, and plays the result.
 */
import {
  DEFAULT_READ_ALOUD_SPEED,
  DEFAULT_READ_ALOUD_VOICE,
  DEFAULT_READ_ALOUD_WORD_PAUSE_MS,
  MAX_READ_ALOUD_SPEED,
  MAX_READ_ALOUD_WORD_PAUSE_MS,
  MIN_READ_ALOUD_SPEED,
} from "@sparky/contracts/settings";

import { isElectron } from "~/env";
import {
  fetchPrimaryEnvironment,
  isSameOriginBrowserPrimary,
} from "~/environments/primary/httpLayer";
import { resolvePrimaryEnvironmentHttpUrl } from "~/environments/primary/target";

import type { ReadAloudRequest, ReadAloudResponse, ReadAloudSuccess } from "./readAloud.worker";
import {
  resolveReadAloudVoice,
  sanitizeReadAloudSettings,
  type ReadAloudSettingsInput,
  type ReadAloudSettingsLimits,
} from "./voiceOptions";

const READ_ALOUD_SETTINGS_LIMITS: ReadAloudSettingsLimits = {
  defaultVoice: DEFAULT_READ_ALOUD_VOICE,
  defaultSpeed: DEFAULT_READ_ALOUD_SPEED,
  minSpeed: MIN_READ_ALOUD_SPEED,
  maxSpeed: MAX_READ_ALOUD_SPEED,
  defaultWordPauseMs: DEFAULT_READ_ALOUD_WORD_PAUSE_MS,
  maxWordPauseMs: MAX_READ_ALOUD_WORD_PAUSE_MS,
};

// The speech model is served by the environment's own server. On a hosted static
// frontend that server is elsewhere, so read-aloud controls stay hidden there.
export const READ_ALOUD_AVAILABLE = isElectron || isSameOriginBrowserPrimary();

const MODEL_PATH = "/api/sparky/read-aloud/model";
const MODEL_FETCH_TIMEOUT_MS = 60_000;
const GGUF_MAGIC = "GGUF";

type Pending = {
  readonly resolve: (response: ReadAloudSuccess) => void;
  readonly reject: (error: Error) => void;
};

let worker: Worker | null = null;
let nextRequestId = 1;
const pending = new Map<number, Pending>();
let loading: Promise<readonly string[]> | null = null;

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
      entry.resolve(event.data);
    } else {
      entry.reject(new Error(event.data.error));
    }
  });
  created.addEventListener("error", (event: ErrorEvent) => {
    // Keep the worker's own message when it has one, so the cause is not hidden.
    const detail = event.message ? ` ${event.message}` : "";
    resetWorker(new Error(`The speech worker stopped unexpectedly.${detail}`));
  });
  created.addEventListener("messageerror", () => {
    resetWorker(new Error("The speech worker sent a reply that could not be read."));
  });
  worker = created;
  return created;
}

function send(message: ReadAloudRequest, transfer: Transferable[] = []): Promise<ReadAloudSuccess> {
  return new Promise((resolve, reject) => {
    pending.set(message.id, { resolve, reject });
    getWorker().postMessage(message, transfer);
  });
}

/**
 * Downloads (once, via the server cache) and loads the speech model.
 * Resolves with the voice names the model offers. Safe to call repeatedly;
 * a failed attempt is retried on the next call.
 */
export function preloadReadAloud(): Promise<readonly string[]> {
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
        const loaded = await send({ type: "load", id: nextRequestId++, model }, [model]);
        if (!loaded.voices || loaded.voices.length === 0) {
          throw new Error("The speech model offers no voices.");
        }
        return loaded.voices;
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

/** Voice names the speech model offers. Loads the model first if needed. */
export function listReadAloudVoices(): Promise<readonly string[]> {
  return preloadReadAloud();
}

/**
 * Synthesizes `text` with the given voice settings and returns WAV file bytes.
 * A voice the model does not offer falls back to the default voice, then the first one.
 */
export async function synthesizeSpeech(
  text: string,
  settings: ReadAloudSettingsInput,
): Promise<ArrayBuffer> {
  // Saved settings may be missing or out of range; clamp or default them before use.
  const sanitized = sanitizeReadAloudSettings(settings, READ_ALOUD_SETTINGS_LIMITS);
  const voices = await preloadReadAloud();
  const voice = resolveReadAloudVoice(voices, sanitized.voice, DEFAULT_READ_ALOUD_VOICE);
  if (!voice) {
    throw new Error("The speech model offers no voices.");
  }
  const response = await send({
    type: "speak",
    id: nextRequestId++,
    text,
    options: { voice, speed: sanitized.speed, wordPauseMs: sanitized.wordPauseMs },
  });
  if (!response.wav) {
    throw new Error("The speech model returned no audio.");
  }
  return response.wav;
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
 * Use `consumeWav` only when the caller owns an uncached buffer: Web Audio
 * detaches the supplied bytes while decoding.
 */
export function playSpeech(
  wav: ArrayBuffer,
  onEnd: () => void,
  onError: (message: string) => void = () => undefined,
  options?: { readonly consumeWav?: boolean },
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
      const buffer = await context.decodeAudioData(options?.consumeWav ? wav : wav.slice(0));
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
