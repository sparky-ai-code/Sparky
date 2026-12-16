export function appendDictationText(draft: string, text: string): string {
  const spoken = text.trim();
  if (!spoken) return draft;
  return draft + (draft && !/\s$/.test(draft) ? " " : "") + spoken;
}
