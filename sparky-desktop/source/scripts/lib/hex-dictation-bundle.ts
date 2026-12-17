import { createHash } from "node:crypto";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import { HttpClient, HttpClientResponse } from "effect/unstable/http";
import { ChildProcess, ChildProcessSpawner } from "effect/unstable/process";

class HexBundleError extends Data.TaggedError("HexBundleError")<{
  readonly message: string;
}> {}

export const HEX_ENGINE_COMMIT = "48a100638f108a5c65ebce08658fb05a08cdf000";
export const HEX_MODEL_REVISION = "e964315c3683c5c767418452ccce0819f455ac11";
export const HEX_MODEL_NAME = "cohere-transcribe-2.0-nano-Q8_0.gguf";
export const HEX_MODEL_BYTES = 527_797_280;
export const HEX_MODEL_SHA256 = "2afb16bce03e75f2c25aefc3dbc0eaba8734a98a6ddb3bba50147d6b6fcbcd89";
const ENGINE_REPOSITORY = "https://github.com/anomalyco/transcribe.cpp.git";
const MODEL_URL = `https://huggingface.co/handy-computer/cohere-transcribe-2.0-nano-gguf/resolve/${HEX_MODEL_REVISION}/${HEX_MODEL_NAME}`;

export const verifyHexModel = Effect.fn("hex.verifyModel")(function* (file: string) {
  const fs = yield* FileSystem.FileSystem;
  const info = yield* fs.stat(file);
  if (info.type !== "File" || info.size !== BigInt(HEX_MODEL_BYTES)) {
    return yield* new HexBundleError({
      message: "Unexpected Hex model size; refusing to package a partial or wrong model.",
    });
  }
  const hash = createHash("sha256");
  yield* fs.stream(file).pipe(
    Stream.runForEach((chunk) =>
      Effect.sync(() => {
        hash.update(chunk);
      }),
    ),
  );
  if (hash.digest("hex") !== HEX_MODEL_SHA256) {
    return yield* new HexBundleError({
      message: "Hex model SHA-256 mismatch; refusing to package it.",
    });
  }
});

type Platform = "mac" | "linux" | "win";
type Arch = "x64" | "arm64" | "universal";
export function hexBuildTargets(platform: Platform, arch: Arch): ("x64" | "arm64")[] {
  if (arch !== "universal") return [arch];
  if (platform !== "mac") throw new Error("Universal Hex builds are only supported on macOS.");
  return ["x64", "arm64"];
}

const run = Effect.fn("hex.buildCommand")(function* (command: string, args: string[], cwd: string) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  return yield* Effect.scoped(
    Effect.gen(function* () {
      const child = yield* spawner.spawn(ChildProcess.make(command, args, { cwd }));
      const tail = (stream: typeof child.stdout) =>
        stream.pipe(
          Stream.decodeText(),
          Stream.runFold(
            () => "",
            (acc, text) => (acc + text).slice(-8_192),
          ),
        );
      const [stdout, stderr, exitCode] = yield* Effect.all(
        [tail(child.stdout), tail(child.stderr), child.exitCode],
        { concurrency: "unbounded" },
      );
      if (Number(exitCode) !== 0) {
        return yield* new HexBundleError({
          message: `Could not build bundled Hex dictation (${command}, exit ${exitCode}). ${stderr || stdout}`,
        });
      }
      return stdout.trim();
    }),
  );
});

export const stageHexDictation = Effect.fn("hex.stageDictation")(function* (input: {
  repoRoot: string;
  resourcesDir: string;
  platform: Platform;
  arch: Arch;
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { repoRoot, resourcesDir, platform, arch } = input;
  const platformName = { mac: "darwin", win: "win32", linux: "linux" }[platform];
  if (process.platform !== platformName || (platform === "linux" && process.arch !== arch)) {
    return yield* new HexBundleError({
      message: `Build the Hex-bundled ${platform}/${arch} installer on a compatible host.`,
    });
  }
  const temp = yield* fs.makeTempDirectoryScoped({ prefix: "sparky-hex-build-" });
  const source = path.join(temp, "engine");
  yield* fs.makeDirectory(source);
  yield* run("git", ["init", "-q"], source);
  yield* run("git", ["fetch", "-q", "--depth=1", ENGINE_REPOSITORY, HEX_ENGINE_COMMIT], source);
  yield* run("git", ["checkout", "-q", "--detach", "FETCH_HEAD"], source);
  if ((yield* run("git", ["rev-parse", "HEAD"], source)) !== HEX_ENGINE_COMMIT) {
    return yield* new HexBundleError({ message: "Unexpected Hex engine revision." });
  }
  const cmakeFile = path.join(source, "CMakeLists.txt");
  const cmakeSource = yield* fs.readFileString(cmakeFile);
  yield* fs.writeFileString(cmakeFile, cmakeSource + '\ninclude("${SPARKY_HEX_HELPER_CMAKE}")\n');
  const helper = path.join(repoRoot, "apps/desktop/native/hex-dictation");
  const cmake = process.env.SPARKY_HEX_CMAKE ?? "cmake";
  const targetDir = path.join(resourcesDir, "hex-dictation");
  yield* fs.makeDirectory(targetDir, { recursive: true });
  const exe = platform === "win" ? "sparky-hex-dictate.exe" : "sparky-hex-dictate";
  const binaries: string[] = [];
  for (const target of hexBuildTargets(platform, arch)) {
    const build = path.join(temp, `build-${target}`);
    const install = path.join(temp, `install-${target}`);
    yield* run(
      cmake,
      [
        "-S",
        source,
        "-B",
        build,
        `-DSPARKY_HEX_HELPER_CMAKE=${path.join(helper, "helper.cmake")}`,
        "-DCMAKE_BUILD_TYPE=Release",
        "-DTRANSCRIBE_BUILD_TESTS=OFF",
        "-DTRANSCRIBE_BUILD_EXAMPLES=OFF",
        "-DTRANSCRIBE_BUILD_TOOLS=OFF",
        "-DTRANSCRIBE_BUILD_SHARED=OFF",
        "-DTRANSCRIBE_METAL=OFF",
        "-DTRANSCRIBE_VULKAN=OFF",
        "-DTRANSCRIBE_CUDA=OFF",
        "-DTRANSCRIBE_HIP=OFF",
        "-DTRANSCRIBE_X86_CONSERVATIVE=ON",
        "-DGGML_NATIVE=OFF",
        ...(platform === "mac"
          ? [`-DCMAKE_OSX_ARCHITECTURES=${target === "x64" ? "x86_64" : "arm64"}`]
          : []),
        ...(platform === "win"
          ? ["-A", target === "x64" ? "x64" : "ARM64", "-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded"]
          : []),
      ],
      repoRoot,
    );
    yield* run(
      cmake,
      [
        "--build",
        build,
        "--config",
        "Release",
        "--parallel",
        "3",
        "--target",
        "sparky-hex-dictate",
      ],
      repoRoot,
    );
    yield* run(
      cmake,
      [
        "--install",
        build,
        "--config",
        "Release",
        "--component",
        "sparky-hex-dictate",
        "--prefix",
        install,
      ],
      repoRoot,
    );
    binaries.push(path.join(install, exe));
  }
  const packagedExe = path.join(targetDir, exe);
  const firstBinary = binaries[0];
  if (!firstBinary)
    return yield* new HexBundleError({ message: "No bundled Hex inference helper was built." });
  if (arch === "universal")
    yield* run("lipo", ["-create", ...binaries, "-output", packagedExe], repoRoot);
  else yield* fs.copyFile(firstBinary, packagedExe);

  // A predownloaded weights file can speed up local/CI builds, but the exact
  // same size and SHA-256 checks always apply. No code in the app fetches it.
  const model = path.join(targetDir, HEX_MODEL_NAME);
  const localModel = process.env.SPARKY_HEX_BUILD_MODEL;
  if (localModel) {
    yield* verifyHexModel(localModel);
    yield* fs.copyFile(localModel, model);
  } else {
    const http = yield* HttpClient.HttpClient;
    yield* Effect.gen(function* () {
      const response = yield* http
        .get(MODEL_URL)
        .pipe(Effect.flatMap(HttpClientResponse.filterStatusOk));
      let bytes = 0;
      yield* response.stream.pipe(
        Stream.mapEffect((chunk) => {
          bytes += chunk.byteLength;
          return bytes <= HEX_MODEL_BYTES
            ? Effect.succeed(chunk)
            : Effect.fail(
                new HexBundleError({ message: "Hex model response exceeded its pinned size." }),
              );
        }),
        Stream.run(fs.sink(model, { flag: "wx" })),
      );
    }).pipe(Effect.timeout("10 minutes"));
  }
  yield* verifyHexModel(model);
  for (const [from, to] of [
    [path.join(source, "LICENSE"), "LICENSE-transcribe.cpp.txt"],
    [path.join(source, "THIRD-PARTY-LICENSES.md"), "LICENSE-engine-dependencies.md"],
    [path.join(helper, "LICENSE-model.txt"), "LICENSE-model.txt"],
    [path.join(helper, "NOTICE.md"), "NOTICE.md"],
  ] as const)
    yield* fs.copyFile(from, path.join(targetDir, to));
});

// Validate the files actually copied into Electron's unpacked app output, not
// merely the candidates in its extraResources source folder.
export const verifyPackagedHexDictation = Effect.fn("hex.verifyPackagedDictation")(function* (
  dist: string,
  platform: Platform,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const roots: string[] = [];
  for (const entry of yield* fs.readDirectory(dist)) {
    const dir = path.join(dist, entry);
    if ((yield* fs.stat(dir)).type !== "Directory") continue;
    const platformPrefix = platform === "win" ? "win" : platform;
    if (platform !== "mac" && entry.startsWith(platformPrefix) && entry.endsWith("unpacked")) {
      roots.push(path.join(dir, "resources"));
    } else if (platform === "mac" && /^mac(?:-|$)/.test(entry)) {
      for (const app of yield* fs.readDirectory(dir)) {
        if (app.endsWith(".app") && (yield* fs.stat(path.join(dir, app))).type === "Directory")
          roots.push(path.join(dir, app, "Contents", "Resources"));
      }
    }
  }
  if (!roots.length)
    return yield* new HexBundleError({
      message: "Could not verify Hex model in Electron's packaged application.",
    });
  const exe = platform === "win" ? "sparky-hex-dictate.exe" : "sparky-hex-dictate";
  for (const root of roots) {
    const dir = path.join(root, "hex-dictation");
    yield* verifyHexModel(path.join(dir, HEX_MODEL_NAME));
    const helper = yield* fs.stat(path.join(dir, exe));
    if (helper.type !== "File" || helper.size === 0n)
      return yield* new HexBundleError({ message: "Missing Hex helper in packaged application." });
  }
});
