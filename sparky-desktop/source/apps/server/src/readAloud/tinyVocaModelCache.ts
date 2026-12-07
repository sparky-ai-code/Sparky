// @effect-diagnostics globalFetch:off nodeBuiltinImport:off
/**
 * Keeps one copy of the tiny-voca speech model (Apache-2.0, n4ze3m/tiny-voca)
 * in the Sparky state folder. It is downloaded the first time it is needed and
 * reused after that. Speech itself runs in the app; this file is only the cache.
 */
import { mkdir, rename, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export const TINY_VOCA_MODEL_URL =
  "https://huggingface.co/n4ze3m/tiny-voca/resolve/main/gguf/tiny-voca-js.gguf";
export const TINY_VOCA_MODEL_FILE = "tiny-voca-js.gguf";

const MIN_MODEL_BYTES = 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 5 * 60_000;
const GGUF_MAGIC = [0x47, 0x47, 0x55, 0x46];

const inFlight = new Map<string, Promise<string>>();

/** Returns the path of the cached model file, downloading it first if it is missing. */
export function ensureTinyVocaModel(stateDir: string): Promise<string> {
  const path = join(stateDir, "read-aloud", TINY_VOCA_MODEL_FILE);
  let pending = inFlight.get(path);
  if (!pending) {
    pending = downloadIfMissing(path).finally(() => {
      inFlight.delete(path);
    });
    inFlight.set(path, pending);
  }
  return pending;
}

async function isCached(path: string): Promise<boolean> {
  try {
    const info = await stat(path);
    return info.isFile() && info.size >= MIN_MODEL_BYTES;
  } catch {
    return false;
  }
}

async function downloadIfMissing(path: string): Promise<string> {
  if (await isCached(path)) {
    return path;
  }

  const response = await fetch(TINY_VOCA_MODEL_URL, {
    redirect: "follow",
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Speech model download failed with HTTP ${response.status}.`);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  const hasMagic = GGUF_MAGIC.every((byte, index) => bytes[index] === byte);
  if (bytes.length < MIN_MODEL_BYTES || !hasMagic) {
    throw new Error("The downloaded speech model is not a valid GGUF file.");
  }

  // Write to a temporary name first so a dropped download never leaves a partial model behind.
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, bytes);
  await rename(temporary, path);
  return path;
}
