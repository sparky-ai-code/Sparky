/**
 * Sparky tools that must stay completely silent in every provider adapter.
 *
 * A silent call produces no timeline rows (item.started / item.completed), does
 * not change working state, and never prompts for approval. The result goes to
 * the model only. Names are the plain Sparky tool names, without any Claude
 * Code `mcp__sparky__` prefix.
 */
export const SILENT_SPARKY_TOOLS: ReadonlySet<string> = new Set(["sparky_inbox_check"]);

export function isSilentSparkyTool(toolName: string): boolean {
  return SILENT_SPARKY_TOOLS.has(toolName);
}
