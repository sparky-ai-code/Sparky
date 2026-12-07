// Paths and local-secret loading. Nothing here is committed: all secrets live under
// the user's Sparky data folder (~/.sparky) or in paths the user points at with env vars.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const SPARKY_DATA_DIR = join(homedir(), ".sparky");

// Same location the Sparky Rust runtime uses for its ChatGPT sign-in (crates/sparky_ai).
export const CODEX_AUTH_FILE = join(
  process.env.SPARKY_CODEX_HOME || join(SPARKY_DATA_DIR, "codex-auth"),
  "auth.json",
);

// Only a SHA-256 hash of the gateway bearer token is stored on disk.
export const GATEWAY_TOKEN_HASH_FILE = join(SPARKY_DATA_DIR, "chatgpt-gateway", "token.sha256");

// Local credentials file for OpenAI / Anthropic API keys (KEY=value lines, dotenv style).
export const DEFAULT_API_KEYS_FILE = join(SPARKY_DATA_DIR, "keys", "api-keys.env");

// Key names the gateway and helpers know about. Other names in the file are loaded as-is.
export const KEY_NAMES = ["OPENAI_API_KEY", "ANTHROPIC_API_KEY"];

export function apiKeysFilePath() {
  return process.env.SPARKY_API_KEYS_FILE || DEFAULT_API_KEYS_FILE;
}

// Minimal dotenv parser: supports comments, blank lines, optional `export `, and
// single- or double-quoted values. It does not expand variables.
export function parseEnvText(text) {
  const values = {};
  for (const rawLine of text.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/u.exec(line);
    if (!match) continue;
    let value = match[2].trim();
    const quote = value[0];
    if ((quote === '"' || quote === "'") && value.endsWith(quote) && value.length >= 2) {
      value = value.slice(1, -1);
    }
    values[match[1]] = value;
  }
  return values;
}

// Reads the local keys file. Returns {} when the file is absent; never logs values.
export function loadLocalApiKeys(file = apiKeysFilePath()) {
  if (!existsSync(file)) return {};
  return parseEnvText(readFileSync(file, "utf8"));
}

// Copies keys into process.env. Variables that are already set in the environment win,
// so a box or CI that exports a key explicitly is never overridden by the file.
// Returns the names that were set (names only, never values).
export function applyLocalApiKeys(values, env = process.env) {
  const applied = [];
  for (const [name, value] of Object.entries(values)) {
    if (env[name] === undefined && value !== "") {
      env[name] = value;
      applied.push(name);
    }
  }
  return applied;
}
