// @effect-diagnostics nodeBuiltinImport:off
/**
 * Locates the tiny-voca speech model that ships inside the Sparky app bundle.
 *
 * The desktop app sets SPARKY_READ_ALOUD_MODEL_PATH for the backend it starts
 * (packaged: the app resources folder; dev: the checkout's resources folder).
 * The server never downloads the model.
 */
import { stat } from "node:fs/promises";

export const READ_ALOUD_MODEL_ENV = "SPARKY_READ_ALOUD_MODEL_PATH";

/** Returns the bundled model path when it is set and points at a file, otherwise undefined. */
export async function resolveBundledTinyVocaModel(): Promise<string | undefined> {
  const modelPath = process.env[READ_ALOUD_MODEL_ENV]?.trim();
  if (!modelPath) {
    return undefined;
  }
  try {
    const info = await stat(modelPath);
    return info.isFile() ? modelPath : undefined;
  } catch {
    return undefined;
  }
}
