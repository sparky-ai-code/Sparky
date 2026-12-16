import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { appendFile, copyFile, mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";

export const HEX_ENGINE_COMMIT = "48a100638f108a5c65ebce08658fb05a08cdf000";
export const HEX_MODEL_REVISION = "e964315c3683c5c767418452ccce0819f455ac11";
export const HEX_MODEL_NAME = "cohere-transcribe-2.0-nano-Q8_0.gguf";
export const HEX_MODEL_BYTES = 527_797_280;
export const HEX_MODEL_SHA256 = "2afb16bce03e75f2c25aefc3dbc0eaba8734a98a6ddb3bba50147d6b6fcbcd89";
const ENGINE_REPOSITORY = "https://github.com/anomalyco/transcribe.cpp.git";
const MODEL_URL = `https://huggingface.co/handy-computer/cohere-transcribe-2.0-nano-gguf/resolve/${HEX_MODEL_REVISION}/${HEX_MODEL_NAME}`;
const exec = promisify(execFile);

export async function verifyHexModel(file: string): Promise<void> {
  const info = await stat(file);
  if (!info.isFile() || info.size !== HEX_MODEL_BYTES) {
    throw new Error("Unexpected Hex model size; refusing to package a partial or wrong model.");
  }
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  if (hash.digest("hex") !== HEX_MODEL_SHA256) {
    throw new Error("Hex model SHA-256 mismatch; refusing to package it.");
  }
}

type Platform = "mac" | "linux" | "win";
type Arch = "x64" | "arm64" | "universal";
export function hexBuildTargets(platform: Platform, arch: Arch): ("x64" | "arm64")[] {
  if (arch !== "universal") return [arch];
  if (platform !== "mac") throw new Error("Universal Hex builds are only supported on macOS.");
  return ["x64", "arm64"];
}

async function run(command: string, args: string[], cwd: string): Promise<string> {
  try {
    return (await exec(command, args, { cwd, maxBuffer: 8 * 1024 * 1024 })).stdout.trim();
  } catch (cause) {
    throw new Error(`Could not build bundled Hex dictation (${command}).`, { cause });
  }
}

export async function stageHexDictation(input: {
  repoRoot: string;
  resourcesDir: string;
  platform: Platform;
  arch: Arch;
}): Promise<void> {
  const { repoRoot, resourcesDir, platform, arch } = input;
  const platformName = { mac: "darwin", win: "win32", linux: "linux" }[platform];
  if (process.platform !== platformName || (platform === "linux" && process.arch !== arch)) {
    throw new Error(`Build the Hex-bundled ${platform}/${arch} installer on a compatible host.`);
  }
  const temp = await mkdtemp(path.join(tmpdir(), "sparky-hex-build-"));
  try {
    const source = path.join(temp, "engine");
    await mkdir(source);
    await run("git", ["init", "-q"], source);
    await run("git", ["fetch", "-q", "--depth=1", ENGINE_REPOSITORY, HEX_ENGINE_COMMIT], source);
    await run("git", ["checkout", "-q", "--detach", "FETCH_HEAD"], source);
    if ((await run("git", ["rev-parse", "HEAD"], source)) !== HEX_ENGINE_COMMIT) {
      throw new Error("Unexpected Hex engine revision.");
    }
    await appendFile(
      path.join(source, "CMakeLists.txt"),
      '\ninclude("${SPARKY_HEX_HELPER_CMAKE}")\n',
    );
    const helper = path.join(repoRoot, "apps/desktop/native/hex-dictation");
    const cmake = process.env.SPARKY_HEX_CMAKE ?? "cmake";
    const targetDir = path.join(resourcesDir, "hex-dictation");
    await mkdir(targetDir, { recursive: true });
    const exe = platform === "win" ? "sparky-hex-dictate.exe" : "sparky-hex-dictate";
    const binaries: string[] = [];
    for (const target of hexBuildTargets(platform, arch)) {
      const build = path.join(temp, `build-${target}`);
      const install = path.join(temp, `install-${target}`);
      await run(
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
            ? [
                "-A",
                target === "x64" ? "x64" : "ARM64",
                "-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded",
              ]
            : []),
        ],
        repoRoot,
      );
      await run(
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
      await run(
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
    if (!firstBinary) throw new Error("No bundled Hex inference helper was built.");
    if (arch === "universal")
      await run("lipo", ["-create", ...binaries, "-output", packagedExe], repoRoot);
    else await copyFile(firstBinary, packagedExe);

    // A predownloaded weights file can speed up local/CI builds, but the exact
    // same size and SHA-256 checks always apply. No code in the app fetches it.
    const model = path.join(targetDir, HEX_MODEL_NAME);
    const localModel = process.env.SPARKY_HEX_BUILD_MODEL;
    if (localModel) {
      await verifyHexModel(localModel);
      await copyFile(localModel, model);
    } else {
      const response = await fetch(MODEL_URL, { signal: AbortSignal.timeout(10 * 60_000) });
      if (!response.ok || !response.body)
        throw new Error("Could not fetch the pinned Hex model for packaging.");
      const reader = response.body.getReader();
      async function* boundedModelDownload() {
        let bytes = 0;
        try {
          for (;;) {
            const next = await reader.read();
            if (next.done) return;
            bytes += next.value.byteLength;
            if (bytes > HEX_MODEL_BYTES)
              throw new Error("Hex model response exceeded its pinned size.");
            yield next.value;
          }
        } finally {
          await reader.cancel().catch(() => {});
          reader.releaseLock();
        }
      }
      await pipeline(boundedModelDownload(), createWriteStream(model, { flags: "wx" }));
    }
    await verifyHexModel(model);
    for (const [from, to] of [
      [path.join(source, "LICENSE"), "LICENSE-transcribe.cpp.txt"],
      [path.join(source, "THIRD-PARTY-LICENSES.md"), "LICENSE-engine-dependencies.md"],
      [path.join(helper, "LICENSE-model.txt"), "LICENSE-model.txt"],
      [path.join(helper, "NOTICE.md"), "NOTICE.md"],
    ] as const)
      await copyFile(from, path.join(targetDir, to));
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

// Validate the files actually copied into Electron's unpacked app output, not
// merely the candidates in its extraResources source folder.
export async function verifyPackagedHexDictation(dist: string, platform: Platform): Promise<void> {
  const { readdir } = await import("node:fs/promises");
  const roots: string[] = [];
  for (const entry of await readdir(dist, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(dist, entry.name);
    const platformPrefix = platform === "win" ? "win" : platform;
    if (
      platform !== "mac" &&
      entry.name.startsWith(platformPrefix) &&
      entry.name.endsWith("unpacked")
    ) {
      roots.push(path.join(dir, "resources"));
    } else if (platform === "mac" && /^mac(?:-|$)/.test(entry.name)) {
      for (const app of await readdir(dir, { withFileTypes: true })) {
        if (app.isDirectory() && app.name.endsWith(".app"))
          roots.push(path.join(dir, app.name, "Contents", "Resources"));
      }
    }
  }
  if (!roots.length)
    throw new Error("Could not verify Hex model in Electron's packaged application.");
  const exe = platform === "win" ? "sparky-hex-dictate.exe" : "sparky-hex-dictate";
  for (const root of roots) {
    const dir = path.join(root, "hex-dictation");
    await verifyHexModel(path.join(dir, HEX_MODEL_NAME));
    const helper = await stat(path.join(dir, exe));
    if (!helper.isFile() || helper.size === 0)
      throw new Error("Missing Hex helper in packaged application.");
  }
}
