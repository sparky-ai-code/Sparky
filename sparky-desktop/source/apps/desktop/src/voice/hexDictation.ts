import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/unstable/process";

const MODEL = "cohere-transcribe-2.0-nano-Q8_0.gguf";
const MODEL_BYTES = 527_797_280n;
const MAX_PCM_BYTES = 16_000 * 2 * 30;
const MAX_TRANSCRIPT_BYTES = 32_768;
const EXECUTABLE = process.platform === "win32" ? "sparky-hex-dictate.exe" : "sparky-hex-dictate";

class HexDictationError extends Data.TaggedError("HexDictationError")<{
  readonly message: string;
}> {}

export function verifyVoiceInput(input: unknown): input is ArrayBuffer {
  return (
    input instanceof ArrayBuffer &&
    input.byteLength > 0 &&
    input.byteLength <= MAX_PCM_BYTES &&
    input.byteLength % 2 === 0
  );
}

export const hasBundledVoice = Effect.fn("hex.hasBundledVoice")(function* (dir: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* Effect.gen(function* () {
    const helper = yield* fs.stat(path.join(dir, EXECUTABLE));
    if (helper.type !== "File" || (process.platform !== "win32" && (helper.mode & 0o111) === 0))
      return false;
    const model = yield* fs.stat(path.join(dir, MODEL));
    return model.type === "File" && model.size === MODEL_BYTES;
  }).pipe(Effect.orElseSucceed(() => false));
});

export const transcribeBundledVoice = Effect.fn("hex.transcribeBundledVoice")(function* (
  dir: string,
  input: unknown,
) {
  if (!verifyVoiceInput(input)) {
    return yield* new HexDictationError({ message: "Invalid dictation recording." });
  }
  if (!(yield* hasBundledVoice(dir))) {
    return yield* new HexDictationError({ message: "The bundled voice model is missing." });
  }
  const path = yield* Path.Path;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  return yield* Effect.scoped(
    Effect.gen(function* () {
      const child = yield* spawner.spawn(
        ChildProcess.make(path.join(dir, EXECUTABLE), [], {
          cwd: dir,
          stdin: Stream.succeed(new Uint8Array(input)),
          stderr: "ignore",
        }),
      );
      let bytes = 0;
      const output = yield* child.stdout.pipe(
        Stream.mapEffect((chunk) => {
          bytes += chunk.length;
          return bytes <= MAX_TRANSCRIPT_BYTES
            ? Effect.succeed(chunk)
            : Effect.fail(
                new HexDictationError({ message: "Offline dictation output was too large." }),
              );
        }),
        Stream.runCollect,
      );
      if (Number(yield* child.exitCode) !== 0) {
        return yield* new HexDictationError({
          message: "Offline dictation could not transcribe this recording.",
        });
      }
      return Buffer.concat(output).toString("utf8").trim();
    }),
  ).pipe(Effect.timeout("120 seconds"));
});
