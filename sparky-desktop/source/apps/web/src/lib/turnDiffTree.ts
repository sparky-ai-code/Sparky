import type { TurnDiffFileChange } from "../types";

export interface TurnDiffStat {
  additions: number;
  deletions: number;
}

export interface TurnDiffTreeDirectoryNode {
  kind: "directory";
  name: string;
  path: string;
  stat: TurnDiffStat;
  children: TurnDiffTreeNode[];
}

export interface TurnDiffTreeFileNode {
  kind: "file";
  name: string;
  path: string;
  stat: TurnDiffStat | null;
}

export type TurnDiffTreeNode = TurnDiffTreeDirectoryNode | TurnDiffTreeFileNode;

interface MutableDirectoryNode {
  name: string;
  path: string;
  stat: TurnDiffStat;
  directories: Map<string, MutableDirectoryNode>;
  files: TurnDiffTreeFileNode[];
}

let nameCollator: Intl.Collator | undefined;

function normalizePathSegments(pathValue: string): string[] {
  return pathValue.match(/[^/\\]+/g) ?? [];
}

function compareByName(a: { name: string }, b: { name: string }): number {
  nameCollator ??= new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  return nameCollator.compare(a.name, b.name);
}

function readStat(file: TurnDiffFileChange): TurnDiffStat | null {
  if (typeof file.additions !== "number" || typeof file.deletions !== "number") {
    return null;
  }
  return {
    additions: file.additions,
    deletions: file.deletions,
  };
}

function toDirectoryNode(directory: MutableDirectoryNode): TurnDiffTreeDirectoryNode {
  // Stop at a branch or a file before materializing children, so each subtree is built once.
  let current = directory;
  let name = current.name;
  while (current.files.length === 0 && current.directories.size === 1) {
    const [child] = current.directories.values();
    if (!child) break;
    name += `/${child.name}`;
    current = child;
  }

  return {
    kind: "directory",
    name,
    path: current.path,
    stat: current.stat,
    children: toTreeNodes(current),
  };
}

function toTreeNodes(directory: MutableDirectoryNode): TurnDiffTreeNode[] {
  const subdirectories = Array.from(directory.directories.values())
    .sort(compareByName)
    .map(toDirectoryNode);
  return [...subdirectories, ...directory.files.sort(compareByName)];
}

export function summarizeTurnDiffStats(files: ReadonlyArray<TurnDiffFileChange>): TurnDiffStat {
  return files.reduce(
    (acc, file) => {
      const stat = readStat(file);
      if (!stat) return acc;
      return {
        additions: acc.additions + stat.additions,
        deletions: acc.deletions + stat.deletions,
      };
    },
    { additions: 0, deletions: 0 },
  );
}

export function buildTurnDiffTree(files: ReadonlyArray<TurnDiffFileChange>): TurnDiffTreeNode[] {
  const root: MutableDirectoryNode = {
    name: "",
    path: "",
    stat: { additions: 0, deletions: 0 },
    directories: new Map(),
    files: [],
  };

  for (const file of files) {
    const segments = normalizePathSegments(file.path);
    const fileName = segments.pop();
    if (!fileName) continue;
    const stat = readStat(file);
    let current = root;

    for (const segment of segments) {
      let child = current.directories.get(segment);
      if (!child) {
        child = {
          name: segment,
          path: current.path ? `${current.path}/${segment}` : segment,
          stat: { additions: 0, deletions: 0 },
          directories: new Map(),
          files: [],
        };
        current.directories.set(segment, child);
      }
      if (stat) {
        child.stat.additions += stat.additions;
        child.stat.deletions += stat.deletions;
      }
      current = child;
    }

    current.files.push({
      kind: "file",
      name: fileName,
      path: current.path ? `${current.path}/${fileName}` : fileName,
      stat,
    });
  }

  return toTreeNodes(root);
}
