import { getPullRequestAddedLineMap } from "@sparky/shared/pullRequestReview";

// Keep offsets in the provider's original text. No trimming whitespace,
// normalizing line endings or inventing paths for an ambiguous rename.
export interface PatchFile {
  readonly title: string;
  readonly raw: string;
  readonly header: string;
  readonly hunks: ReadonlyArray<{ readonly text: string; readonly offset: number }>;
  readonly first: number;
  readonly offset: number;
  readonly comparable: boolean;
  readonly manualReason: string | null;
}

export interface PatchIndex {
  readonly files: ReadonlyArray<PatchFile>;
  readonly hunkCount: number;
}

function validHunk(text: string): boolean {
  const lines = text.split("\n");
  const match = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@(?: |\r?$)/.exec(lines[0] ?? "");
  if (!match) return false;
  let before = Number(match[1] ?? 1);
  let after = Number(match[2] ?? 1);
  let changed = false;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (i === lines.length - 1 && line === "") break;
    if (line === "\\ No newline at end of file") continue;
    if (line.startsWith(" ")) {
      before--;
      after--;
    } else if (line.startsWith("-")) {
      before--;
      changed = true;
    } else if (line.startsWith("+")) {
      after--;
      changed = true;
    } else {
      return false;
    }
  }
  return changed && before === 0 && after === 0;
}

// Inline eligibility is not a receipt that the provider actually saw a file.
function manualReasonFor(raw: string, hunks: number, header: string): string | null {
  if (/^(?:Binary files |GIT binary patch)/m.test(header)) return "Binary file";
  if (hunks === 0) {
    return /^@@/m.test(raw) ? "Incomplete or unsupported hunk" : "No text hunks";
  }
  if (getPullRequestAddedLineMap(raw).size > 0) return null;
  return /^\+(?!\+\+ )/m.test(raw) ? "No supported anchor" : "No added lines";
}

function indexFile(raw: string, first: number, offset: number): PatchFile {
  const [header = "", ...parts] = raw.split(/(?=^@@ )/m);
  const meta = header.split("\n");
  const from = meta
    .find((line) => line.startsWith("--- "))
    ?.slice(4)
    .replace(/\t$/, "");
  const to = meta
    .find((line) => line.startsWith("+++ "))
    ?.slice(4)
    .replace(/\t$/, "");
  const label = meta[0]?.slice("diff --git ".length) ?? "";
  const title = to?.startsWith("b/")
    ? to.slice(2)
    : from?.startsWith("a/")
      ? from.slice(2)
      : label.includes(" b/")
        ? label.slice(label.lastIndexOf(" b/") + 3)
        : label;
  // A text hunk may be readable but still unsuitable for cross-range
  // matching (e.g. renames, quoted names, unusual file headers).
  let at = offset + header.length;
  const hunks = parts.every(validHunk)
    ? parts.map((text) => {
        const start = at;
        at += text.length;
        return { text, offset: start };
      })
    : [];
  const comparable =
    hunks.length > 0 &&
    title.length > 0 &&
    label === `a/${title} b/${title}` &&
    (from === `a/${title}` || from === "/dev/null") &&
    (to === `b/${title}` || to === "/dev/null") &&
    from !== to &&
    !raw.includes("\uFFFD");
  const manualReason = manualReasonFor(raw, hunks.length, header);
  return { title, raw, header, hunks, first, offset, comparable, manualReason };
}

export function indexPatch(diff: string): PatchIndex {
  const files: PatchFile[] = [];
  let hunkCount = 0;
  let offset = 0;
  if (diff.startsWith("diff --git ")) {
    for (const raw of diff.split(/(?=^diff --git )/m)) {
      const file = indexFile(raw, hunkCount, offset);
      offset += raw.length;
      files.push(file);
      hunkCount += file.hunks.length;
    }
  }
  return { files, hunkCount };
}

export function findFiles(index: PatchIndex, query: string): PatchFile[] {
  const term = query.trim().toLowerCase();
  return index.files.filter((file) => file.title.toLowerCase().includes(term));
}

export function nextUnread(
  files: ReadonlyArray<PatchFile>,
  read: ReadonlySet<number>,
  current: number,
): number | undefined {
  let wrap: number | undefined;
  for (const file of files) {
    for (let id = file.first; id < file.first + file.hunks.length; id++) {
      if (read.has(id)) continue;
      if (id > current) return id;
      wrap ??= id;
    }
  }
  return wrap;
}

// This is a comparison of *patch text*, not source/behavioral equivalence.
// Keep exact strings (including all context, whitespace and index lines)
// by reference in memory, rather than risk a hash collision hiding an edit.
export interface PatchPin {
  readonly base: string;
  readonly head: string;
  readonly byPath: ReadonlyMap<string, string | null>;
}

export function pinPatch(index: PatchIndex, base: string, head: string): PatchPin {
  const byPath = new Map<string, string | null>();
  for (const file of index.files) {
    byPath.set(file.title, file.comparable && !byPath.has(file.title) ? file.raw : null);
  }
  return { base, head, byPath };
}

export function comparePatch(previous: PatchPin, current: PatchPin) {
  const matches = new Set<string>();
  const uncertain = new Set<string>();
  const absent = new Set(previous.byPath.keys());
  for (const [title, raw] of current.byPath) {
    absent.delete(title);
    const prior = previous.byPath.get(title);
    if (raw === null || prior === null) uncertain.add(title);
    else if (raw === prior) matches.add(title);
  }
  return { matches, uncertain, absent, baseMoved: previous.base !== current.base };
}
