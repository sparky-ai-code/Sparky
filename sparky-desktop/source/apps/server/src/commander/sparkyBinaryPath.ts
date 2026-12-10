/**
 * Resolves the Sparky binary path the same way the Sparky driver does
 * (provider/Drivers/SparkyDriver.ts): the instance's configured `binaryPath`,
 * then the SPARKY_BINARY_PATH environment variable, then "sparky".
 *
 * Kept as a pure module so it can be tested without loading the Sparky adapter.
 *
 * @module commander/sparkyBinaryPath
 */

/** Reads `binaryPath` from a provider instance's opaque `config` value. */
export function configuredBinaryPath(config: unknown): string {
  if (typeof config !== "object" || config === null) return "";
  const value = (config as { readonly binaryPath?: unknown }).binaryPath;
  return typeof value === "string" ? value.trim() : "";
}

export function resolveSparkyBinaryPath(input: {
  /** The Sparky instance's `config` from server settings, if any. */
  readonly instanceConfig: unknown;
  readonly environment: Readonly<Record<string, string | undefined>>;
}): string {
  return (
    configuredBinaryPath(input.instanceConfig) ||
    input.environment.SPARKY_BINARY_PATH?.trim() ||
    "sparky"
  );
}
