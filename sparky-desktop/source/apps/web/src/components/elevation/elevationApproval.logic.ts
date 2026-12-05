/**
 * Renders the exact command the user is approving. Arguments with whitespace
 * or quotes are wrapped in double quotes so the display matches what runs.
 */
export function formatElevationCommand(file: string, args: ReadonlyArray<string>): string {
  return [file, ...args].map(quoteForDisplay).join(" ");
}

function quoteForDisplay(value: string): string {
  if (value.length > 0 && !/[\s"]/.test(value)) {
    return value;
  }
  return `"${value.replace(/"/g, '\\"')}"`;
}
