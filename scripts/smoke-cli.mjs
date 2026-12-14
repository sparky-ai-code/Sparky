import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";

// Timestamp the arrival of each record, not the time the whole command finishes.
// readline also delivers a final JSON record without a trailing newline.
export async function runCli(binary, args, apiKey, timeoutMs = 30_000) {
  const startedAt = performance.now();
  const child = spawn(binary, args, {
    env: { ...process.env, OPENAI_API_KEY: apiKey },
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const events = [];
  let failure;
  let stderr = "";
  function stop(error) {
    if (failure) return;
    failure = error;
    child.kill("SIGKILL");
    // Descendants can inherit these pipes even after the direct child dies.
    // Closing our read ends lets the child's close event settle on timeout.
    child.stdout.destroy();
    child.stderr.destroy();
  }
  const deadline = setTimeout(() => stop(new Error(`Sparky timed out after ${timeoutMs} ms`)), timeoutMs);
  try {
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    lines.on("line", (line) => {
      if (failure || !line.trim()) return;
      try {
        events.push({ at: Math.round(performance.now() - startedAt), value: JSON.parse(line) });
      } catch (cause) {
        stop(new Error(`Invalid JSON from Sparky at event ${events.length + 1}`, { cause }));
      }
    });
    // once also rejects on spawn errors, so an absent CLI still runs cleanup.
    const [code, signal] = await once(child, "close");
    if (failure) throw failure;
    if (code !== 0) throw new Error(stderr || `Sparky exited with ${signal ?? "code " + code}`);
    return events;
  } finally {
    clearTimeout(deadline);
    lines.close();
  }
}

export async function withMockProvider(name, respond, check) {
  const workspace = await mkdtemp(join(tmpdir(), `sparky-${name}-smoke-`));
  const server = createServer(respond);
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Mock server did not bind a TCP port");
    const binary = process.argv[2]
      ? resolve(process.argv[2])
      : resolve("target", "release", process.platform === "win32" ? "sparky.exe" : "sparky");
    const runPrompt = (prompt, sessionId) => runCli(binary, [
      "--json-stream",
      "--provider", "openai",
      "--model", `mock-${name}-model`,
      "--base-url", `http://127.0.0.1:${address.port}/v1`,
      "--cwd", workspace,
      "--prompt", prompt,
      ...(sessionId ? ["--session", sessionId] : []),
    ], `${name}-smoke-key`);
    return await check({ workspace, runPrompt });
  } finally {
    server.close();
    server.closeAllConnections();
    await rm(workspace, { recursive: true, force: true });
  }
}
