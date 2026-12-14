import type { ProjectEntry } from "@sparky/contracts";
import { normalizeSearchQuery, scoreQueryMatch } from "@sparky/shared/searchRanking";

export interface FileTreeNode {
  readonly path: string;
  readonly name: string;
  readonly kind: ProjectEntry["kind"];
  readonly children: ReadonlyArray<FileTreeNode>;
  readonly searchSegments: ReadonlyArray<string>;
  readonly searchWords: ReadonlyArray<string>;
}

export interface VisibleFileTreeNode {
  readonly node: FileTreeNode;
  readonly depth: number;
}

interface MutableFileTreeNode {
  path: string;
  name: string;
  kind: ProjectEntry["kind"];
  children: Map<string, MutableFileTreeNode>;
}

function createMutableNode(
  path: string,
  name: string,
  kind: ProjectEntry["kind"],
): MutableFileTreeNode {
  return {
    path,
    name,
    kind,
    children: new Map(),
  };
}

function splitSearchWords(value: string): ReadonlyArray<string> {
  return value
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((word) => word.toLowerCase());
}

const SORT_LOCALE_OPTIONS: Intl.CollatorOptions = { numeric: true, sensitivity: "base" };

function freezeTree(root: MutableFileTreeNode): ReadonlyArray<FileTreeNode> {
  // Reuse the locale's numeric comparison for every sibling group in this build.
  let collator: Intl.Collator | undefined;
  function compareNodes(left: MutableFileTreeNode, right: MutableFileTreeNode): number {
    if (left.kind !== right.kind) {
      return left.kind === "directory" ? -1 : 1;
    }
    if (typeof Intl === "undefined" || typeof Intl.Collator !== "function") {
      return left.name.localeCompare(right.name, undefined, SORT_LOCALE_OPTIONS);
    }
    collator ??= new Intl.Collator(undefined, SORT_LOCALE_OPTIONS);
    return collator.compare(left.name, right.name);
  }

  function freezeChildren(
    parent: MutableFileTreeNode,
    parentSegments: ReadonlyArray<string>,
    parentWords: ReadonlyArray<string>,
  ): ReadonlyArray<FileTreeNode> {
    return [...parent.children.values()].sort(compareNodes).map((node) => {
      const searchSegments = [...parentSegments, node.name.toLowerCase()];
      const searchWords = parentWords.concat(splitSearchWords(node.name));
      return {
        path: node.path,
        name: node.name,
        kind: node.kind,
        children: node.children.size === 0 ? [] : freezeChildren(node, searchSegments, searchWords),
        searchSegments,
        searchWords,
      };
    });
  }

  return freezeChildren(root, [], []);
}

export function buildFileTree(entries: ReadonlyArray<ProjectEntry>): ReadonlyArray<FileTreeNode> {
  const root = createMutableNode("", "", "directory");

  for (const entry of entries) {
    const parts = entry.path.split("/").filter(Boolean);
    if (parts.length === 0) {
      continue;
    }

    let current = root;
    for (let index = 0; index < parts.length; index += 1) {
      const part = parts[index];
      if (!part) {
        continue;
      }

      const isLeaf = index === parts.length - 1;
      let child = current.children.get(part);
      if (!child) {
        const path = current.path ? `${current.path}/${part}` : part;
        child = createMutableNode(path, part, isLeaf ? entry.kind : "directory");
        current.children.set(part, child);
      } else if (isLeaf) {
        child.kind = entry.kind;
      }
      current = child;
    }
  }

  return freezeTree(root);
}

export function countFileNodes(nodes: ReadonlyArray<FileTreeNode>): number {
  let count = 0;
  for (const node of nodes) {
    if (node.kind === "file") {
      count += 1;
    } else {
      count += countFileNodes(node.children);
    }
  }
  return count;
}

export function defaultExpandedTreePaths(nodes: ReadonlyArray<FileTreeNode>): ReadonlySet<string> {
  const expanded = new Set<string>();
  for (const node of nodes) {
    if (node.kind === "directory") {
      expanded.add(node.path);
    }
  }
  return expanded;
}

function valueMatchesSearchToken(value: string, token: string, fuzzy: boolean): boolean {
  return (
    scoreQueryMatch({
      value,
      query: token,
      exactBase: 0,
      prefixBase: 2,
      boundaryBase: 4,
      includesBase: 6,
      ...(fuzzy ? { fuzzyBase: 100 } : {}),
      boundaryMarkers: ["/", "-", "_", "."],
    }) !== null
  );
}

function nodeMatchesSearch(node: FileTreeNode, tokens: ReadonlyArray<string>): boolean {
  return tokens.every(
    (token) =>
      node.searchSegments.some((segment) => valueMatchesSearchToken(segment, token, false)) ||
      node.searchWords.some((word) => valueMatchesSearchToken(word, token, true)),
  );
}

function flattenNode(
  output: VisibleFileTreeNode[],
  node: FileTreeNode,
  depth: number,
  expanded: ReadonlySet<string>,
  searchTokens: ReadonlyArray<string>,
): boolean {
  const isSearching = searchTokens.length > 0;
  const matches = isSearching && nodeMatchesSearch(node, searchTokens);
  let descendantMatches = false;
  const childOutput: VisibleFileTreeNode[] = [];

  if (node.kind === "directory" && (expanded.has(node.path) || isSearching)) {
    for (const child of node.children) {
      if (flattenNode(childOutput, child, depth + 1, expanded, searchTokens)) {
        descendantMatches = true;
      }
    }
  }

  const visible = !isSearching || matches || descendantMatches;
  if (!visible) {
    return false;
  }

  output.push({ node, depth });
  output.push(...childOutput);
  return matches || descendantMatches;
}

export function flattenFileTree(input: {
  readonly nodes: ReadonlyArray<FileTreeNode>;
  readonly expanded: ReadonlySet<string>;
  readonly searchQuery?: string;
}): ReadonlyArray<VisibleFileTreeNode> {
  const output: VisibleFileTreeNode[] = [];
  const normalizedSearch = normalizeSearchQuery(input.searchQuery ?? "");
  const searchTokens = normalizedSearch.split(/[\s/\\._-]+/).filter(Boolean);
  for (const node of input.nodes) {
    flattenNode(output, node, 0, input.expanded, searchTokens);
  }
  return output;
}

export function firstFilePath(nodes: ReadonlyArray<FileTreeNode>): string | null {
  for (const node of nodes) {
    if (node.kind === "file") {
      return node.path;
    }
    const child = firstFilePath(node.children);
    if (child !== null) {
      return child;
    }
  }
  return null;
}
