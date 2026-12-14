import { describe, expect, it, vi } from "vite-plus/test";
import type { ProjectEntry } from "@sparky/contracts";

import {
  buildFileTree,
  countFileNodes,
  defaultExpandedTreePaths,
  firstFilePath,
  flattenFileTree,
} from "./fileTree";

const entries = [
  { kind: "file", path: "README.md" },
  { kind: "directory", path: "src" },
  { kind: "file", path: "src/index.ts" },
  { kind: "file", path: "src/components/App.tsx" },
  { kind: "file", path: "package.json" },
] satisfies ReadonlyArray<ProjectEntry>;

describe("mobile file tree helpers", () => {
  it("builds a deterministic hierarchy with directories before files", () => {
    const tree = buildFileTree(entries);

    expect(tree.map((node) => `${node.kind}:${node.path}`)).toEqual([
      "directory:src",
      "file:package.json",
      "file:README.md",
    ]);
    expect(tree[0]?.children.map((node) => `${node.kind}:${node.path}`)).toEqual([
      "directory:src/components",
      "file:src/index.ts",
    ]);
    expect(countFileNodes(tree)).toBe(4);
    expect(firstFilePath(tree)).toBe("src/components/App.tsx");
  });

  it("keeps normalized paths and inherited search terms independent across siblings", () => {
    const tree = buildFileTree([
      { kind: "file", path: "//.MyRepo//HTTPClient/Job10.test.ts/" },
      { kind: "file", path: ".MyRepo/HTTPClient/Job2.ts" },
      { kind: "directory", path: ".MyRepo/HTTPClient" },
      { kind: "file", path: ".MyRepo/HTTPClient/Job2.ts" },
      { kind: "file", path: "///" },
    ]);
    const client = tree[0]?.children[0];

    expect(tree).toHaveLength(1);
    expect(client?.searchWords).toEqual(["my", "repo", "http", "client"]);
    expect(client?.children).toEqual([
      {
        kind: "file",
        path: ".MyRepo/HTTPClient/Job2.ts",
        name: "Job2.ts",
        children: [],
        searchSegments: [".myrepo", "httpclient", "job2.ts"],
        searchWords: ["my", "repo", "http", "client", "job2", "ts"],
      },
      {
        kind: "file",
        path: ".MyRepo/HTTPClient/Job10.test.ts",
        name: "Job10.test.ts",
        children: [],
        searchSegments: [".myrepo", "httpclient", "job10.test.ts"],
        searchWords: ["my", "repo", "http", "client", "job10", "test", "ts"],
      },
    ]);
  });

  it("retains input order for equivalent names and honors the last explicit kind", () => {
    const tree = buildFileTree([
      { kind: "file", path: "src/Doc2" },
      { kind: "file", path: "src/doc2" },
      { kind: "file", path: "src/DOC2" },
      { kind: "file", path: "src/sub" },
      { kind: "directory", path: "src/sub" },
    ]);

    expect(tree[0]?.children.map((node) => node.name)).toEqual(["sub", "Doc2", "doc2", "DOC2"]);
  });

  it("falls back to localeCompare when the runtime has no Intl.Collator", () => {
    vi.stubGlobal("Intl", {});
    try {
      const tree = buildFileTree([
        { kind: "file", path: "file10" },
        { kind: "file", path: "file2" },
      ]);

      expect(tree.map((node) => node.name)).toEqual(["file2", "file10"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("flattens expanded directories and hides collapsed descendants", () => {
    const tree = buildFileTree(entries);

    expect(
      flattenFileTree({
        nodes: tree,
        expanded: new Set(["src"]),
      }).map((item) => `${item.depth}:${item.node.path}`),
    ).toEqual(["0:src", "1:src/components", "1:src/index.ts", "0:package.json", "0:README.md"]);

    expect(
      flattenFileTree({
        nodes: tree,
        expanded: new Set(),
      }).map((item) => item.node.path),
    ).toEqual(["src", "package.json", "README.md"]);
  });

  it("includes matching descendants and their ancestors during search", () => {
    const tree = buildFileTree(entries);

    expect(
      flattenFileTree({
        nodes: tree,
        expanded: new Set(),
        searchQuery: "app",
      }).map((item) => item.node.path),
    ).toEqual(["src", "src/components", "src/components/App.tsx"]);
  });

  it("supports fuzzy, whitespace-separated path queries", () => {
    const tree = buildFileTree([
      {
        kind: "file",
        path: ".plans/19-version-control-phase-1-vcs-driver-foundation.md",
      },
      {
        kind: "file",
        path: ".repos/alchemy-effect/examples/aws-lambda/src/JobNotifications.ts",
      },
      { kind: "directory", path: "apps/web/src/components/chat" },
      { kind: "file", path: "apps/web/src/components/chat/ChatHeader.test.ts" },
      { kind: "file", path: "apps/web/src/components/chat/ChatHeader.tsx" },
      { kind: "file", path: "apps/web/src/components/chat/Composer.tsx" },
    ]);

    const expectedPaths = [
      "apps",
      "apps/web",
      "apps/web/src",
      "apps/web/src/components",
      "apps/web/src/components/chat",
      "apps/web/src/components/chat/ChatHeader.test.ts",
      "apps/web/src/components/chat/ChatHeader.tsx",
    ];

    for (const searchQuery of ["chat hea", "cht hdr"]) {
      expect(
        flattenFileTree({
          nodes: tree,
          expanded: new Set(),
          searchQuery,
        }).map((item) => item.node.path),
      ).toEqual(expectedPaths);
    }
  });

  it("expands top-level directories by default", () => {
    const tree = buildFileTree(entries);

    expect([...defaultExpandedTreePaths(tree)]).toEqual(["src"]);
  });
});
