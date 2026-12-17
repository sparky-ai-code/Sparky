import type { VcsListRefsInput, VcsRef } from "@sparky/contracts";
import { dedupeRemoteBranchesWithLocalMatches } from "@sparky/shared/git";

const DEFAULT_PAGE_SIZE = 100;

const priority = (ref: VcsRef): number => (ref.current ? 0 : ref.isDefault ? 1 : 2);

/** Select and order one page from Git's unsorted local and remote ref rows. */
export function buildGitRefPage(
  local: ReadonlyArray<VcsRef>,
  remote: ReadonlyArray<VcsRef>,
  lastCommit: ReadonlyMap<string, number>,
  input: Pick<
    VcsListRefsInput,
    "cursor" | "limit" | "query" | "refKind" | "includeMatchingRemoteRefs"
  >,
): { refs: VcsRef[]; totalCount: number; nextCursor: number | null } {
  // Keep all locals available for deduplication even in a remote-only or prefixed search.
  const unique =
    input.refKind === "local"
      ? local
      : input.includeMatchingRemoteRefs
        ? input.refKind === "remote"
          ? remote
          : [...local, ...remote]
        : dedupeRemoteBranchesWithLocalMatches([...local, ...remote]);
  const query = input.query?.toLowerCase();
  const matches: VcsRef[] = [];
  for (const ref of unique) {
    if (input.refKind === "local" && ref.isRemote) continue;
    if (input.refKind === "remote" && !ref.isRemote) continue;
    if (query && !ref.name.toLowerCase().includes(query)) continue;
    matches.push(ref);
  }
  matches.sort(
    (left, right) =>
      priority(left) - priority(right) ||
      Number(Boolean(left.isRemote)) - Number(Boolean(right.isRemote)) ||
      (lastCommit.get(right.name) ?? 0) - (lastCommit.get(left.name) ?? 0) ||
      left.name.localeCompare(right.name),
  );
  const cursor = input.cursor ?? 0;
  const refs = matches.slice(cursor, cursor + (input.limit ?? DEFAULT_PAGE_SIZE));
  return {
    refs,
    totalCount: matches.length,
    nextCursor: cursor + refs.length < matches.length ? cursor + refs.length : null,
  };
}
