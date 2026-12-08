import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import { makeComputerUseDriver } from "./ComputerUseDriver.ts";

// A tiny fake newline-delimited JSON-RPC MCP server. Like the real `cua-driver`,
// it handles one request at a time. `arguments.ms` makes a call take that long;
// a call named "hang" never answers.
const fakeServer = `
const rl = require("node:readline").createInterface({ input: process.stdin });
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let chain = Promise.resolve();
rl.on("line", (line) => {
  const m = JSON.parse(line);
  if (m.id === undefined) return;
  chain = chain.then(async () => {
    if (m.method === "tools/call" && m.params.name === "hang") return new Promise(() => {});
    let result = {};
    if (m.method === "tools/list") result = { tools: [{ name: "screenshot" }] };
    if (m.method === "tools/call") {
      await delay(Number(m.params.arguments?.ms ?? 0));
      result = { echoed: m.params };
    }
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, result }) + "\\n");
  });
});
`;

it.effect("lists and calls tools over one long-lived stdio process", () => {
  const driver = makeComputerUseDriver({
    command: process.execPath,
    args: ["-e", fakeServer],
  });
  return Effect.gen(function* () {
    expect(yield* driver.listTools()).toEqual([{ name: "screenshot" }]);
    expect(yield* driver.callTool("click", { x: 1 })).toEqual({
      echoed: { name: "click", arguments: { x: 1 } },
    });
  }).pipe(Effect.ensuring(driver.close()));
});

it.effect("reports a clear error when the driver binary is missing", () => {
  const driver = makeComputerUseDriver({ command: "definitely-not-a-real-cua-driver" });
  return Effect.gen(function* () {
    const error = yield* driver.listTools().pipe(Effect.flip);
    expect(error.message).toMatch(
      /Could not start computer-use driver: Cua Driver is missing \('definitely-not-a-real-cua-driver' was not found\)/,
    );
  }).pipe(Effect.ensuring(driver.close()));
});

it.effect("times each call from when the driver starts it, not when it was queued", () => {
  // Each call takes 200ms of driver time and the limit is 300ms. The second call
  // waits 200ms in the driver's queue, so it only passes if its clock starts late.
  const driver = makeComputerUseDriver({
    command: process.execPath,
    args: ["-e", fakeServer],
    requestTimeoutMs: 300,
  });
  return Effect.gen(function* () {
    yield* driver.listTools();
    const results = yield* Effect.all(
      [driver.callTool("click", { ms: 200 }), driver.callTool("click", { ms: 200 })],
      { concurrency: 2 },
    );
    expect(results).toHaveLength(2);
  }).pipe(Effect.ensuring(driver.close()));
});

it.effect("restarts a wedged driver so later calls recover", () => {
  const driver = makeComputerUseDriver({
    command: process.execPath,
    args: ["-e", fakeServer],
    requestTimeoutMs: 200,
  });
  return Effect.gen(function* () {
    const message = yield* driver.callTool("hang", {}).pipe(
      Effect.map(() => "succeeded"),
      Effect.catch((error) => Effect.succeed(error.message)),
    );
    expect(message).toMatch(/timed out.*restarted/);
    expect(yield* driver.callTool("click", { x: 2 })).toEqual({
      echoed: { name: "click", arguments: { x: 2 } },
    });
  }).pipe(Effect.ensuring(driver.close()));
});

it.effect("gives slow discovery tools a longer budget than the default", () => {
  // The default limit also covers the initialize handshake, which includes a cold
  // Node start, so it is kept well above that to avoid flaking on slow machines.
  // The list_apps call takes longer than the default but fits in its own budget.
  const driver = makeComputerUseDriver({
    command: process.execPath,
    args: ["-e", fakeServer],
    requestTimeoutMs: 1_000,
    toolTimeoutsMs: { list_apps: 5_000 },
  });
  return Effect.gen(function* () {
    expect(yield* driver.callTool("list_apps", { ms: 1_500 })).toEqual({
      echoed: { name: "list_apps", arguments: { ms: 1_500 } },
    });
  }).pipe(Effect.ensuring(driver.close()));
});
