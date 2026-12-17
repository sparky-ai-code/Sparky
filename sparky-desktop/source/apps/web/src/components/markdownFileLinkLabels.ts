interface FilePath {
  readonly raw: string;
  readonly parents: readonly string[];
}

interface SuffixNode {
  count: number;
  children?: Map<string, SuffixNode>;
}

/** Compute only display labels; the original path remains the lookup key. */
export function buildFileLinkParentSuffixByPath(filePaths: readonly string[]): Map<string, string> {
  const byName = new Map<string, FilePath | Map<string, FilePath>>();
  for (const raw of filePaths) {
    const parents = raw.replaceAll("\\", "/").split("/").filter(Boolean);
    const basename = parents.pop();
    if (!basename) continue;
    const group = byName.get(basename);
    if (group instanceof Map) {
      if (!group.has(raw)) group.set(raw, { raw, parents });
    } else if (group === undefined) {
      byName.set(basename, { raw, parents });
    } else if (group.raw !== raw) {
      byName.set(
        basename,
        new Map([
          [group.raw, group],
          [raw, { raw, parents }],
        ]),
      );
    }
  }

  const labels = new Map<string, string>();
  const label = ({ raw, parents }: FilePath, depth: number) => {
    if (parents.length > 0) labels.set(raw, parents.slice(-Math.max(depth, 2)).join("/"));
  };

  for (const group of byName.values()) {
    if (!(group instanceof Map)) continue;
    if (group.size === 2) {
      const [first, second] = [...group.values()] as [FilePath, FilePath];
      let shared = 0;
      while (
        shared < first.parents.length &&
        shared < second.parents.length &&
        first.parents.at(-shared - 1) === second.parents.at(-shared - 1)
      )
        shared += 1;
      label(first, shared + 1);
      label(second, shared + 1);
      continue;
    }

    // Count reversed parent prefixes once; the first unshared node determines
    // the shortest distinguishing suffix. The label still shows at least two
    // parent segments whenever the path has them.
    const root: SuffixNode = { count: 0 };
    for (const { parents } of group.values()) {
      let node = root;
      for (let index = parents.length - 1; index >= 0; index -= 1) {
        const segment = parents[index]!;
        const children = (node.children ??= new Map());
        let child = children.get(segment);
        if (!child) {
          child = { count: 0 };
          children.set(segment, child);
        }
        child.count += 1;
        node = child;
      }
    }
    for (const entry of group.values()) {
      let node = root;
      let depth = 0;
      for (let index = entry.parents.length - 1; index >= 0; index -= 1) {
        node = node.children!.get(entry.parents[index]!)!;
        depth += 1;
        if (node.count === 1) break;
      }
      label(entry, depth);
    }
  }

  return labels;
}
