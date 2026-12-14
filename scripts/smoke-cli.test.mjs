import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";

import { runCli } from "./smoke-cli.mjs";

const exec = promisify(execFile);
const run = (source, timeout = 3_000) => runCli(process.execPath, ["-e", source], "mock-key", timeout);

test("records split JSONL, CRLF, blank lines, and a final record without newline", async () => {
  const events = await run(String.raw`
    process.stdout.write('{"type":"delta","delta":"Hi"}\r\n \r\n{"type":');
    setTimeout(() => process.stdout.write('"result","response":"Hi"}'), 75);
  `);
  assert.deepEqual(events.map(({ value }) => value), [
    { type: "delta", delta: "Hi" },
    { type: "result", response: "Hi" },
  ]);
  assert.ok(events[1].at > events[0].at);
});

test("malformed output rejects without waiting for the process to exit", async () => {
  await assert.rejects(
    run('console.log("{}"); console.log("not JSON"); setInterval(() => {}, 1000)'),
    /Invalid JSON from Sparky at event 2/,
  );
});

test("preserves diagnostics on a non-zero exit", async () => {
  await assert.rejects(run('console.error("mock failure"); process.exitCode = 4'), /mock failure/);
});

test("terminates a hung CLI even if it ignores SIGTERM", { timeout: 5_000 }, async () => {
  await assert.rejects(
    run('process.on("SIGTERM", () => {}); setInterval(() => {}, 1000)', 250),
    /timed out after 250 ms/,
  );
});

test("a descendant holding the CLI output pipes cannot extend the deadline",
  { skip: process.platform === "win32", timeout: 5_000 }, async () => {
    const time = performance.now();
    const parent = `
      const { spawn } = require("node:child_process");
      spawn(process.execPath, ["-e", "setTimeout(() => {}, 3000)"],
        { stdio: ["ignore", "inherit", "inherit"] }).unref();
      setInterval(() => {}, 1000);
    `;
    await assert.rejects(run(parent, 500), /timed out after 500 ms/);
    assert.ok(performance.now() - time < 2_000);
  });

test("stream smoke rejects a tool completion before its start in the same batch",
  { skip: process.platform === "win32" }, async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "smoke-order-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const binary = join(dir, "reversed-cli");
    await writeFile(binary, `#!/usr/bin/env node
      const tool = { toolCallId: "call-1", toolName: "read" };
      const events = [
        { ...tool, type: "tool.completed", isError: false, output: "Sparky tool streaming works." },
        { ...tool, type: "tool.started", arguments: { path: "README.md" } },
        { type: "delta", delta: "Hel" },
      ];
      process.stdout.write(events.map(event => JSON.stringify(event)).join("\\n") + "\\n");
      setTimeout(() => {
        console.log(JSON.stringify({ type: "delta", delta: "lo" }));
        console.log(JSON.stringify({ type: "result", response: "Hello" }));
      }, 200);
    `, { mode: 0o755 });
    await assert.rejects(
      exec(process.execPath, [join(import.meta.dirname, "stream-smoke.mjs"), binary], { timeout: 5_000 }),
      (error) => /Expected a streamed tool completion event/.test(error.stderr) && !error.killed,
    );
  });

for (const script of ["stream-smoke.mjs", "session-resume-smoke.mjs"]) {
  test(`${script} cleans up its workspace when the CLI is missing`, async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "smoke-test-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    await assert.rejects(
      exec(process.execPath, [join(import.meta.dirname, script), join(dir, "missing-cli")], {
        env: { ...process.env, TMPDIR: dir, TEMP: dir, TMP: dir },
        timeout: 5_000,
      }),
      (error) => /ENOENT/.test(error.stderr) && !error.killed,
    );
    assert.deepEqual(await readdir(dir), []);
  });
}
