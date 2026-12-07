/**
 * Turns an assistant message (markdown) into plain text for the speech model.
 * Code blocks are skipped, links keep their label, and markup symbols are dropped.
 */
export function markdownToSpeechText(markdown: string): string {
  let text = markdown.replace(/\r\n?/g, "\n");

  text = text.replace(/```[\s\S]*?(```|$)/g, " ");
  text = text.replace(/~~~[\s\S]*?(~~~|$)/g, " ");
  text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, " ");
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  text = text.replace(/`([^`]*)`/g, "$1");
  text = text.replace(/<[^>]+>/g, " ");

  text = text.replace(/^\s{0,3}(#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/gm, "");
  text = text.replace(/^\s*\|?[\s:|-]*-[\s:|-]*\|[\s:|-]*$/gm, " ");
  text = text.replace(/\|/g, " ");
  text = text.replace(/\*+|~~|__/g, "");

  return text.replace(/\s+/g, " ").trim();
}
