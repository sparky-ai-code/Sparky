import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import path from "node:path";

const MODEL = "cohere-transcribe-2.0-nano-Q8_0.gguf";
const MODEL_BYTES = 527_797_280;
const MAX_PCM_BYTES = 16_000 * 2 * 30;
const MAX_TRANSCRIPT_BYTES = 32_768;
const TIMEOUT_MS = 120_000;

function executable(dir: string) {
  return path.join(
    dir,
    process.platform === "win32" ? "sparky-hex-dictate.exe" : "sparky-hex-dictate",
  );
}

export function verifyVoiceInput(input: unknown): input is ArrayBuffer {
  return (
    input instanceof ArrayBuffer &&
    input.byteLength > 0 &&
    input.byteLength <= MAX_PCM_BYTES &&
    input.byteLength % 2 === 0
  );
}

export async function hasBundledVoice(dir: string): Promise<boolean> {
  try {
    await access(executable(dir), constants.X_OK);
    const model = await stat(path.join(dir, MODEL));
    return model.isFile() && model.size === MODEL_BYTES;
  } catch {
    return false;
  }
}

export async function transcribeBundledVoice(
  dir: string,
  input: unknown,
  signal?: AbortSignal,
): Promise<string> {
  if (!verifyVoiceInput(input)) throw new Error("Invalid dictation recording.");
  if (!(await hasBundledVoice(dir))) throw new Error("The bundled voice model is missing.");
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(executable(dir), [], {
      cwd: dir,
      stdio: ["pipe", "pipe", "ignore"],
      windowsHide: true,
      ...(signal ? { signal } : {}),
    });
    let bytes = 0;
    let exceeded = false;
    let timedOut = false;
    let childError = false;
    const output: Buffer[] = [];
    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, TIMEOUT_MS);
    child.stdout.on("data", (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > MAX_TRANSCRIPT_BYTES) {
        exceeded = true;
        child.kill();
        return;
      }
      output.push(chunk);
    });
    // A child that exited early may close its pipe before we write the sample.
    // The process exit reports a clean error without exposing paths or audio.
    child.stdin.on("error", () => {});
    child.on("error", () => {
      childError = true;
    });
    child.on("close", (code) => {
      clearTimeout(timeout);
      if (timedOut) reject(new Error("Offline dictation timed out."));
      else if (childError || exceeded || code !== 0)
        reject(new Error("Offline dictation could not transcribe this recording."));
      else resolve(Buffer.concat(output).toString("utf8").trim());
    });
    child.stdin.end(Buffer.from(input));
  });
}
