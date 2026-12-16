import type { VcsRef } from "@sparky/contracts";

export interface BaseRefChoice {
  readonly id: string;
  readonly label: string;
  readonly local: VcsRef | null;
  readonly remote: VcsRef | null;
}

function remoteBranchName(ref: VcsRef): string {
  if (ref.remoteName && ref.name.startsWith(`${ref.remoteName}/`)) {
    return ref.name.slice(ref.remoteName.length + 1);
  }
  return ref.name;
}

function findMatchingRemoteRef(name: string, remoteRefs: ReadonlyArray<VcsRef>): VcsRef | null {
  let firstMatch: VcsRef | null = null;
  for (const remote of remoteRefs) {
    if (remoteBranchName(remote) !== name) continue;
    if (remote.remoteName === "origin") return remote;
    firstMatch ??= remote;
  }
  return firstMatch;
}

function indexRemoteRefsByBranch(remoteRefs: ReadonlyArray<VcsRef>) {
  const originByBranch = new Map<string, VcsRef[]>();
  const otherRemotesByBranch = new Map<string, VcsRef[]>();
  // Stacks are filled backwards so popping preserves the original ref order.
  for (let i = remoteRefs.length - 1; i >= 0; i--) {
    const remote = remoteRefs[i]!;
    const byBranch = remote.remoteName === "origin" ? originByBranch : otherRemotesByBranch;
    const name = remoteBranchName(remote);
    const matches = byBranch.get(name);
    if (matches === undefined) byBranch.set(name, [remote]);
    else matches.push(remote);
  }
  return { originByBranch, otherRemotesByBranch };
}

function takeRemote(matches: VcsRef[] | undefined, unusedRemoteRefs: Set<VcsRef>): VcsRef | null {
  let remote = matches?.pop();
  while (remote !== undefined) {
    // The same ref object can appear more than once in the input.
    if (unusedRemoteRefs.delete(remote)) return remote;
    remote = matches?.pop();
  }
  return null;
}

export function buildBaseRefChoices(
  localRefs: ReadonlyArray<VcsRef>,
  remoteRefs: ReadonlyArray<VcsRef>,
): ReadonlyArray<BaseRefChoice> {
  if (localRefs.length < 2) {
    // A narrow search can return only one local branch; no index is needed.
    const local = localRefs[0];
    const remote = local === undefined ? null : findMatchingRemoteRef(local.name, remoteRefs);
    const choices: BaseRefChoice[] = [];
    if (local !== undefined) {
      choices.push({ id: `local:${local.name}`, label: local.name, local, remote });
    }
    for (const unmatched of remoteRefs) {
      if (unmatched !== remote) choices.push(remoteOnlyChoice(unmatched));
    }
    return choices;
  }

  const unusedRemoteRefs = new Set(remoteRefs);
  const { originByBranch, otherRemotesByBranch } = indexRemoteRefsByBranch(remoteRefs);
  const pairedChoices = localRefs.map((local) => {
    const remote =
      takeRemote(originByBranch.get(local.name), unusedRemoteRefs) ??
      takeRemote(otherRemotesByBranch.get(local.name), unusedRemoteRefs);
    return {
      id: `local:${local.name}`,
      label: local.name,
      local,
      remote,
    };
  });

  const remoteOnlyChoices = remoteRefs
    .filter((remote) => unusedRemoteRefs.has(remote))
    .map(remoteOnlyChoice);

  return [...pairedChoices, ...remoteOnlyChoices];
}

function remoteOnlyChoice(remote: VcsRef): BaseRefChoice {
  return { id: `remote:${remote.name}`, label: remote.name, local: null, remote };
}

export function filterBaseRefChoices(
  choices: ReadonlyArray<BaseRefChoice>,
  query: string,
): ReadonlyArray<BaseRefChoice> {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  if (normalizedQuery.length === 0) return choices;
  return choices.filter(
    (choice) =>
      choice.label.toLocaleLowerCase().includes(normalizedQuery) ||
      choice.local?.name.toLocaleLowerCase().includes(normalizedQuery) === true ||
      choice.remote?.name.toLocaleLowerCase().includes(normalizedQuery) === true,
  );
}
