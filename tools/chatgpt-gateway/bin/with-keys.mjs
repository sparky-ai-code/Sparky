#!/usr/bin/env node
// Runs a command with the local API keys loaded into its environment. Keys are never printed:
// only variable names are shown.
//
//   node bin/with-keys.mjs -- npm test                 Run a test command with the keys
//   node bin/with-keys.mjs --check                     List which key names are available
//   node bin/with-keys.mjs --keys-file <path> -- <cmd> Use a different keys file for this run
//
// Box start-up: set SPARKY_API_KEYS_FILE in the box's environment to the keys file path, or
// start the box's test command through this helper. Variables already exported are not overridden.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";

import { KEY_NAMES, apiKeysFilePath, applyLocalApiKeys, loadLocalApiKeys } from "../src/config.mjs";

const args = process.argv.slice(2);
const separator = args.indexOf("--");
const flags = separator === -1 ? args : args.slice(0, separator);
const command = separator === -1 ? [] : args.slice(separator + 1);

const keysFlag = flags.indexOf("--keys-file");
if (keysFlag !== -1) {
  const path = flags[keysFlag + 1];
  if (!path) {
    console.error("--keys-file needs a path.");
    process.exit(2);
  }
  process.env.SPARKY_API_KEYS_FILE = path;
}

const file = apiKeysFilePath();
const values = loadLocalApiKeys(file);
const applied = applyLocalApiKeys(values);

if (flags.includes("--check")) {
  console.log(`Keys file: ${file} (${existsSync(file) ? "found" : "not found"})`);
  for (const name of KEY_NAMES) {
    const state = process.env[name] ? "set" : "not set";
    console.log(`  ${name}: ${state}`);
  }
  process.exit(0);
}

if (command.length === 0) {
  console.error("Usage: node bin/with-keys.mjs [--keys-file <path>] -- <command> [args...]");
  process.exit(2);
}

console.error(`with-keys: loaded ${applied.length} key(s) from file${applied.length ? `: ${applied.join(", ")}` : ""}`);

const [program, ...programArgs] = command;
// On Windows, npm and similar tools are .cmd shims that spawn() cannot run directly.
const child = spawn(program, programArgs, {
  stdio: "inherit",
  env: process.env,
  shell: process.platform === "win32",
});
child.on("error", (error) => {
  console.error(`with-keys: could not start "${program}": ${error.code ?? error.message}`);
  process.exit(1);
});
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 1);
});
