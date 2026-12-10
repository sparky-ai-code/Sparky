import { useSyncExternalStore } from "react";

/** How many recently opened sites the side-panel browser remembers. */
export const BROWSER_RECENTS_LIMIT = 3;

const BROWSER_RECENTS_STORAGE_KEY = "sparky:browser-recents:v1";

export interface BrowserRecentSite {
  readonly url: string;
  readonly title: string;
}

const NO_SITES: ReadonlyArray<BrowserRecentSite> = [];
let cachedSites: ReadonlyArray<BrowserRecentSite> | null = null;
const listeners = new Set<() => void>();

function siteKey(rawUrl: string): string {
  try {
    return new URL(rawUrl).href;
  } catch {
    return rawUrl;
  }
}

export function isRecordableSiteUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl.trim());
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/** Puts `url` first, drops any earlier entry for the same URL, keeps the newest three. */
export function addRecentSite(
  sites: ReadonlyArray<BrowserRecentSite>,
  rawUrl: string,
  rawTitle = "",
): ReadonlyArray<BrowserRecentSite> {
  const url = rawUrl.trim();
  if (!isRecordableSiteUrl(url)) return sites;
  const key = siteKey(url);
  const previous = sites.find((site) => siteKey(site.url) === key);
  const title = rawTitle.trim() || previous?.title || "";
  return [{ url, title }, ...sites.filter((site) => siteKey(site.url) !== key)].slice(
    0,
    BROWSER_RECENTS_LIMIT,
  );
}

/** Updates the title of a site that is already in the list. Never adds a new entry. */
export function updateRecentSiteTitle(
  sites: ReadonlyArray<BrowserRecentSite>,
  rawUrl: string,
  rawTitle: string,
): ReadonlyArray<BrowserRecentSite> {
  const title = rawTitle.trim();
  if (!title) return sites;
  const key = siteKey(rawUrl.trim());
  if (!sites.some((site) => siteKey(site.url) === key && site.title !== title)) return sites;
  return sites.map((site) => (siteKey(site.url) === key ? { url: site.url, title } : site));
}

/** Validates persisted data: drops malformed, non-web and duplicate entries. */
export function parseRecentSites(raw: unknown): ReadonlyArray<BrowserRecentSite> {
  if (!Array.isArray(raw)) return NO_SITES;
  const seen = new Set<string>();
  const sites: BrowserRecentSite[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue;
    const { url, title } = entry as { url?: unknown; title?: unknown };
    if (typeof url !== "string" || !isRecordableSiteUrl(url)) continue;
    const key = siteKey(url.trim());
    if (seen.has(key)) continue;
    seen.add(key);
    sites.push({ url: url.trim(), title: typeof title === "string" ? title : "" });
    if (sites.length === BROWSER_RECENTS_LIMIT) break;
  }
  return sites;
}

function readPersistedSites(): ReadonlyArray<BrowserRecentSite> {
  if (cachedSites !== null) return cachedSites;
  cachedSites = NO_SITES;
  if (typeof window === "undefined") return cachedSites;
  try {
    const raw = window.localStorage.getItem(BROWSER_RECENTS_STORAGE_KEY);
    if (raw) cachedSites = parseRecentSites(JSON.parse(raw) as unknown);
  } catch {
    cachedSites = NO_SITES;
  }
  return cachedSites;
}

function commitSites(next: ReadonlyArray<BrowserRecentSite>): void {
  if (next === readPersistedSites()) return;
  cachedSites = next;
  try {
    window.localStorage.setItem(BROWSER_RECENTS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage can be full or disabled; the in-memory list still works for this session.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Records a site the user opened. Call it on every open path. */
export function recordRecentSite(url: string, title = ""): void {
  commitSites(addRecentSite(readPersistedSites(), url, title));
}

/** Fills in the page title once the browser reports it. Unknown URLs are ignored. */
export function setRecentSiteTitle(url: string, title: string): void {
  commitSites(updateRecentSiteTitle(readPersistedSites(), url, title));
}

/** Most recent first, at most `BROWSER_RECENTS_LIMIT` entries, no duplicate URLs. */
export function useBrowserRecentSites(): ReadonlyArray<BrowserRecentSite> {
  return useSyncExternalStore(subscribe, readPersistedSites, () => NO_SITES);
}
