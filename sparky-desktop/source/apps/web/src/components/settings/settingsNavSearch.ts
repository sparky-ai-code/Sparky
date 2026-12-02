import type { AppLanguage } from "@sparky/contracts/settings";

import { translate } from "../../language";

/**
 * Matches a settings section against the search query using both its English
 * key and its localized label, so either language finds the section.
 */
export function matchesSettingsNavSearch(
  label: string,
  query: string,
  language: AppLanguage,
): boolean {
  const normalizedQuery = query.trim().toLowerCase();
  if (normalizedQuery.length === 0) {
    return true;
  }
  return (
    label.toLowerCase().includes(normalizedQuery) ||
    translate(language, label).toLowerCase().includes(normalizedQuery)
  );
}
