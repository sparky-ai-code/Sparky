import { normalizeSearchQuery, scoreQueryMatch } from "@sparky/shared/searchRanking";

type ModelPickerSearchableModel = {
  /** Driver kind — indexed so "codex" still matches a Codex Personal instance. */
  driverKind: string;
  /**
   * Instance display name (e.g. "Codex Personal"). Indexed as a search
   * field so typing the custom instance's user-authored name matches its
   * models directly instead of just the driver kind.
   */
  providerDisplayName: string;
  name: string;
  shortName?: string;
  subProvider?: string;
  isFavorite?: boolean;
};

const MODEL_PICKER_FAVORITE_SCORE_BOOST = 24;

interface PreparedModelPickerSearch {
  readonly fields: readonly string[];
  readonly searchText: string;
}

export function prepareModelPickerSearch(
  model: ModelPickerSearchableModel,
): PreparedModelPickerSearch {
  const searchText = buildModelPickerSearchText(model);
  return {
    searchText,
    fields: [
      normalizeSearchQuery(model.name),
      ...(model.shortName ? [normalizeSearchQuery(model.shortName)] : []),
      ...(model.subProvider ? [normalizeSearchQuery(model.subProvider)] : []),
      normalizeSearchQuery(model.driverKind),
      normalizeSearchQuery(model.providerDisplayName),
      searchText,
    ],
  };
}

export function tokenizeModelPickerSearch(query: string): readonly string[] {
  const normalized = normalizeSearchQuery(query);
  return normalized === "" ? [] : normalized.split(/\s+/u);
}

function scoreModelPickerSearchToken(
  field: string,
  token: string,
  fieldBase: number,
): number | null {
  return scoreQueryMatch({
    value: field,
    query: token,
    exactBase: fieldBase,
    prefixBase: fieldBase + 2,
    boundaryBase: fieldBase + 4,
    includesBase: fieldBase + 6,
    ...(token.length >= 3 ? { fuzzyBase: fieldBase + 100 } : {}),
  });
}

export function buildModelPickerSearchText(model: ModelPickerSearchableModel): string {
  return normalizeSearchQuery(
    [model.name, model.shortName, model.subProvider, model.driverKind, model.providerDisplayName]
      .filter((value): value is string => typeof value === "string" && value.length > 0)
      .join(" "),
  );
}

export function scoreModelPickerSearch(
  model: ModelPickerSearchableModel,
  query: string,
): number | null {
  const tokens = tokenizeModelPickerSearch(query);
  if (tokens.length === 0) return 0;
  return scorePreparedModelPickerSearch(prepareModelPickerSearch(model), tokens, model.isFavorite);
}

function scorePreparedModelPickerSearch(
  model: PreparedModelPickerSearch,
  tokens: readonly string[],
  isFavorite?: boolean,
): number | null {
  if (tokens.length === 0) return 0;
  let score = 0;

  for (const token of tokens) {
    let best = Number.POSITIVE_INFINITY;
    for (let index = 0; index < model.fields.length; index += 1) {
      const base = index * 10;
      // Exact match is the minimum score for this field and every later
      // field starts with a higher base.
      if (best <= base) break;
      const fieldScore = scoreModelPickerSearchToken(model.fields[index]!, token, base);
      if (fieldScore !== null && fieldScore < best) best = fieldScore;
    }
    if (best === Number.POSITIVE_INFINITY) return null;
    score += best;
  }

  return isFavorite ? score - MODEL_PICKER_FAVORITE_SCORE_BOOST : score;
}

export function rankModelPickerCandidates<T>(
  candidates: readonly { readonly item: T; readonly search: PreparedModelPickerSearch }[],
  tokens: readonly string[],
  isFavorite: (item: T) => boolean,
  include: (item: T) => boolean,
): T[] {
  const ranked: { item: T; score: number; favorite: boolean; text: string }[] = [];
  for (const { item, search } of candidates) {
    if (!include(item)) continue;
    const favorite = isFavorite(item);
    const score = scorePreparedModelPickerSearch(search, tokens, favorite);
    if (score !== null) ranked.push({ item, score, favorite, text: search.searchText });
  }

  ranked.sort((a, b) => {
    const delta = a.score - b.score;
    if (delta !== 0) return delta;
    if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
    return a.text.localeCompare(b.text);
  });
  return ranked.map((entry) => entry.item);
}
