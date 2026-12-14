import { describe, expect, it } from "vite-plus/test";

import { buildTurnDiffTree, summarizeTurnDiffStats } from "./turnDiffTree";

describe("summarizeTurnDiffStats", () => {
  it("sums only files with numeric additions/deletions", () => {
    const stat = summarizeTurnDiffStats([
      { path: "README.md", kind: "modified", additions: 3, deletions: 1 },
      { path: "docs/notes.md", kind: "modified", additions: 0, deletions: 0 },
      { path: "src/index.ts", kind: "modified", additions: 5, deletions: 2 },
    ]);

    expect(stat).toEqual({ additions: 8, deletions: 3 });
  });
});

describe("buildTurnDiffTree", () => {
  it("builds nested directory nodes with aggregated stats", () => {
    const tree = buildTurnDiffTree([
      { path: "src/index.ts", kind: "modified", additions: 2, deletions: 1 },
      { path: "src/components/Button.tsx", kind: "modified", additions: 4, deletions: 2 },
      { path: "README.md", kind: "modified", additions: 1, deletions: 0 },
    ]);

    expect(tree).toEqual([
      {
        kind: "directory",
        name: "src",
        path: "src",
        stat: { additions: 6, deletions: 3 },
        children: [
          {
            kind: "directory",
            name: "components",
            path: "src/components",
            stat: { additions: 4, deletions: 2 },
            children: [
              {
                kind: "file",
                name: "Button.tsx",
                path: "src/components/Button.tsx",
                stat: { additions: 4, deletions: 2 },
              },
            ],
          },
          {
            kind: "file",
            name: "index.ts",
            path: "src/index.ts",
            stat: { additions: 2, deletions: 1 },
          },
        ],
      },
      {
        kind: "file",
        name: "README.md",
        path: "README.md",
        stat: { additions: 1, deletions: 0 },
      },
    ]);
  });

  it("keeps zero-valued file stats and includes only their numeric contribution", () => {
    const tree = buildTurnDiffTree([
      { path: "docs/notes.md", kind: "modified", additions: 0, deletions: 0 },
      { path: "docs/todo.md", kind: "modified", additions: 1, deletions: 1 },
    ]);

    expect(tree).toEqual([
      {
        kind: "directory",
        name: "docs",
        path: "docs",
        stat: { additions: 1, deletions: 1 },
        children: [
          {
            kind: "file",
            name: "notes.md",
            path: "docs/notes.md",
            stat: { additions: 0, deletions: 0 },
          },
          {
            kind: "file",
            name: "todo.md",
            path: "docs/todo.md",
            stat: { additions: 1, deletions: 1 },
          },
        ],
      },
    ]);
  });

  it("normalizes file paths with windows separators", () => {
    const tree = buildTurnDiffTree([
      { path: "apps\\web\\src\\index.ts", kind: "modified", additions: 2, deletions: 1 },
    ]);

    expect(tree).toEqual([
      {
        kind: "directory",
        name: "apps/web/src",
        path: "apps/web/src",
        stat: { additions: 2, deletions: 1 },
        children: [
          {
            kind: "file",
            name: "index.ts",
            path: "apps/web/src/index.ts",
            stat: { additions: 2, deletions: 1 },
          },
        ],
      },
    ]);
  });

  it("skips empty segments and separator-only paths without trimming file names", () => {
    const tree = buildTurnDiffTree([
      { path: "/src//\\docs/ note.md /", kind: "modified", additions: 1, deletions: 0 },
      { path: "\\///", kind: "modified", additions: 2, deletions: 0 },
    ]);

    expect(tree).toMatchObject([
      {
        path: "src/docs",
        stat: { additions: 1, deletions: 0 },
        children: [{ name: " note.md ", path: "src/docs/ note.md " }],
      },
    ]);
  });

  it("compacts only single-directory chains and stops at branch points", () => {
    const tree = buildTurnDiffTree([
      { path: "apps/server/src/index.ts", kind: "modified", additions: 2, deletions: 1 },
      { path: "apps/server/main.ts", kind: "modified", additions: 4, deletions: 0 },
    ]);

    expect(tree).toEqual([
      {
        kind: "directory",
        name: "apps/server",
        path: "apps/server",
        stat: { additions: 6, deletions: 1 },
        children: [
          {
            kind: "directory",
            name: "src",
            path: "apps/server/src",
            stat: { additions: 2, deletions: 1 },
            children: [
              {
                kind: "file",
                name: "index.ts",
                path: "apps/server/src/index.ts",
                stat: { additions: 2, deletions: 1 },
              },
            ],
          },
          {
            kind: "file",
            name: "main.ts",
            path: "apps/server/main.ts",
            stat: { additions: 4, deletions: 0 },
          },
        ],
      },
    ]);
  });

  it("sorts directories before files, using original segment names and stable numeric ties", () => {
    const files = [
      "doc10.ts",
      "pkg10/index.ts",
      "pkg2/z/index.ts",
      "PKG2/a/index.ts",
      "doc2.ts",
      "DOC2.ts",
    ].map((path) => ({ path, kind: "modified", additions: 1, deletions: 0 }));

    expect(buildTurnDiffTree(files).map((node) => node.name)).toEqual([
      "pkg2/z",
      "PKG2/a",
      "pkg10",
      "doc2.ts",
      "DOC2.ts",
      "doc10.ts",
    ]);
  });

  it("compacts chains on both sides of a branch with distinct paths and totals", () => {
    const [root] = buildTurnDiffTree([
      { path: "app/src/ui/buttons/a.ts", kind: "modified", additions: 3, deletions: 1 },
      { path: "app/src/lib/utils/b.ts", kind: "modified", additions: 0, deletions: 2 },
    ]);

    expect(root).toMatchObject({
      name: "app/src",
      path: "app/src",
      stat: { additions: 3, deletions: 3 },
      children: [
        { name: "lib/utils", path: "app/src/lib/utils", stat: { additions: 0, deletions: 2 } },
        { name: "ui/buttons", path: "app/src/ui/buttons", stat: { additions: 3, deletions: 1 } },
      ],
    });
  });

  it("preserves leading/trailing whitespace in path segments", () => {
    const tree = buildTurnDiffTree([
      { path: "a/file.ts", kind: "modified", additions: 1, deletions: 0 },
      { path: " a/file.ts", kind: "modified", additions: 2, deletions: 0 },
    ]);

    expect(tree).toHaveLength(2);
    const directoryNodes = tree.filter(
      (node): node is Extract<(typeof tree)[number], { kind: "directory" }> =>
        node.kind === "directory",
    );
    expect(directoryNodes.map((node) => node.name).toSorted()).toEqual([" a", "a"]);
    expect(directoryNodes.map((node) => node.path).toSorted()).toEqual([" a", "a"]);
  });
});
