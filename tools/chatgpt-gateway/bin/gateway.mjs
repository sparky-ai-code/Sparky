#!/usr/bin/env node
// Entry point for the personal ChatGPT-subscription gateway.
//   node bin/gateway.mjs login          Sign in with ChatGPT (runs Sparky's own sign-in flow)
//   node bin/gateway.mjs token          Create the bearer token (prints it once, stores a hash)
//   node bin/gateway.mjs token --rotate Replace the bearer token
//   node bin/gateway.mjs status         Show sign-in and key presence (never prints values)
//   node bin/gateway.mjs serve          Start the HTTP server on 127.0.0.1 (default)
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import {
  CODEX_AUTH_FILE,
  GATEWAY_TOKEN_HASH_FILE,
  KEY_NAMES,
  apiKeysFilePath,
  applyLocalApiKeys,
  loadLocalApiKeys,
} from "../src/config.mjs";
import { readCodexCredentials } from "../src/codexAuth.mjs";
import { createGatewayServer } from "../src/server.mjs";
import { generateToken, hashToken } from "../src/security.mjs";

const [command = "serve", ...rest] = process.argv.slice(2);

async function main() {
  switch (command) {
    case "login":
      return login();
    case "token":
      return makeToken(rest.includes("--rotate"));
    case "status":
      return status();
    case "serve":
      return serve();
    default:
      console.error(`Unknown command: ${command}\nUsage: gateway.mjs <login|token|status|serve>`);
      process.exitCode = 2;
  }
}

// Delegates to the Sparky runtime's existing openai-codex sign-in (`sparky --codex-login`).
// Its output goes straight to this terminal; this script never reads or prints tokens.
function login() {
  const binary = process.env.SPARKY_BINARY_PATH || "sparky";
  const child = spawn(binary, ["--codex-login"], { stdio: "inherit" });
  child.on("error", (error) => {
    console.error(`Could not start "${binary}": ${error.code ?? error.message}`);
    console.error("Install Sparky or set SPARKY_BINARY_PATH to the sparky executable.");
    process.exitCode = 1;
  });
  child.on("exit", (code) => {
    if (code === 0) console.log(`Sign-in stored at ${CODEX_AUTH_FILE}`);
    else process.exitCode = code ?? 1;
  });
}

async function makeToken(rotate) {
  if (existsSync(GATEWAY_TOKEN_HASH_FILE) && !rotate) {
    console.error(`A gateway token already exists (${GATEWAY_TOKEN_HASH_FILE}).`);
    console.error("Run `npm run token -- --rotate` to replace it. The old token will stop working.");
    process.exitCode = 1;
    return;
  }
  const token = generateToken();
  await mkdir(dirname(GATEWAY_TOKEN_HASH_FILE), { recursive: true });
  // Only the hash is written to disk; the plaintext token is shown once, below.
  await writeFile(GATEWAY_TOKEN_HASH_FILE, `${hashToken(token)}\n`, { mode: 0o600 });
  console.log("New gateway token (shown once; save it in a password manager):");
  console.log(token);
}

async function status() {
  try {
    await readCodexCredentials();
    console.log(`ChatGPT sign-in: present (${CODEX_AUTH_FILE})`);
  } catch (error) {
    console.log(`ChatGPT sign-in: missing or unusable. ${error.message}`);
  }
  console.log(`Gateway token: ${existsSync(GATEWAY_TOKEN_HASH_FILE) ? "present (hash only)" : "missing. Run: npm run token"}`);
  const keys = loadLocalApiKeys();
  console.log(`Local keys file: ${apiKeysFilePath()} (${existsSync(apiKeysFilePath()) ? "found" : "not found"})`);
  for (const name of KEY_NAMES) {
    const present = Boolean(keys[name] || process.env[name]);
    console.log(`  ${name}: ${present ? "set" : "not set"}`);
  }
}

async function serve() {
  // Keys from the local file become available to the openai and anthropic providers.
  applyLocalApiKeys(loadLocalApiKeys());

  if (!existsSync(GATEWAY_TOKEN_HASH_FILE)) {
    console.error("No gateway token yet. Run: npm run token");
    process.exitCode = 1;
    return;
  }
  const tokenHash = readFileSync(GATEWAY_TOKEN_HASH_FILE, "utf8").trim();

  // Bind to loopback by default. Remote access goes through a tunnel you run yourself (see README).
  const host = process.env.CHATGPT_GATEWAY_HOST || "127.0.0.1";
  const port = Number(process.env.CHATGPT_GATEWAY_PORT || 8787);
  const requestsPerMinute = Number(process.env.CHATGPT_GATEWAY_RATE_LIMIT || 30);
  if (host !== "127.0.0.1" && host !== "localhost") {
    console.warn(`WARNING: binding to ${host}. Anyone who can reach this port needs the token.`);
  }

  const server = createGatewayServer({ tokenHash, requestsPerMinute });
  server.listen(port, host, () => {
    console.log(`ChatGPT gateway listening on http://${host}:${port} (rate limit ${requestsPerMinute}/min)`);
  });
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
