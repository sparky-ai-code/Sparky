import type { PatchPin } from "./patchIndex.ts";

export interface ReadingRange {
  readonly scope: string;
  readonly base: string;
  readonly head: string;
  readonly diff: string;
}

export interface ReadingSession extends ReadingRange {
  readonly file: number;
  readonly hunk: number;
  readonly read: ReadonlySet<number>;
  readonly pin: PatchPin | null;
}

export function bindRange(input: {
  readonly account: string | null;
  readonly pullRequest: string;
  readonly diff: string;
  readonly baseSha: string | undefined;
  readonly headSha: string | null;
  readonly changedFiles: number | undefined;
  readonly indexedFiles: number;
}): ReadingRange | null {
  const { account, pullRequest, diff, baseSha, headSha, changedFiles, indexedFiles } = input;
  const valid = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;
  if (
    !account ||
    !pullRequest ||
    !baseSha ||
    !headSha ||
    !valid.test(baseSha) ||
    !valid.test(headSha) ||
    changedFiles !== indexedFiles ||
    indexedFiles < 1
  )
    return null;
  return {
    scope: JSON.stringify([account, pullRequest]),
    base: baseSha,
    head: headSha,
    diff,
  };
}

// Never persist PR text or decisions to disk. Retain only recent comparisons
// in this window, clearing them explicitly when the account disconnects.
const recent = new Map<string, ReadingSession>();

export function clearReadingSessions(): void {
  recent.clear();
}

export function resumeReading(
  range: ReadingRange,
  previous = recent.get(range.scope),
): ReadingSession {
  const saved = previous?.scope === range.scope ? previous : undefined;
  if (
    saved &&
    saved.base === range.base &&
    saved.head === range.head &&
    saved.diff === range.diff
  ) {
    return saved;
  }
  return { ...range, file: 0, hunk: 0, read: new Set(), pin: saved?.pin ?? null };
}

export function rememberReading(session: ReadingSession): void {
  recent.delete(session.scope);
  recent.set(session.scope, session);
  if (recent.size > 20) {
    const first = recent.keys().next().value;
    if (first !== undefined) recent.delete(first);
  }
}

export function toggleHunk(session: ReadingSession, id: number): ReadingSession {
  const read = new Set(session.read);
  if (read.has(id)) read.delete(id);
  else read.add(id);
  return { ...session, read };
}
