import { describe, expect, it } from "vite-plus/test";

import { buildFileBrowserTreeInput } from "./fileBrowserTreeInput";

describe("file browser tree input", () => {
  it("preserves server path order and encodes directories separately from file names", () => {
    const view = buildFileBrowserTreeInput([
      { path: "src/main.ts", kind: "file" },
      { path: "src", kind: "directory" },
      { path: "docs/ℌi", kind: "directory" },
      { path: "docs/ℌi/notes.md", kind: "file" },
    ]);
    expect(view.paths).toEqual(["src/main.ts", "src/", "docs/ℌi/", "docs/ℌi/notes.md"]);
    expect([...view.entryKinds]).toEqual([
      ["src/main.ts", "file"],
      ["src", "directory"],
      ["docs/ℌi", "directory"],
      ["docs/ℌi/notes.md", "file"],
    ]);
    expect(view.fileCount).toBe(2);
  });

  it("keeps the last kind for repeated keys without dropping input paths or file counts", () => {
    const view = buildFileBrowserTreeInput([
      { path: "duplicate", kind: "file" },
      { path: "duplicate", kind: "directory" },
      { path: "duplicate", kind: "file" },
    ]);
    expect(view.paths).toEqual(["duplicate", "duplicate/", "duplicate"]);
    expect([...view.entryKinds]).toEqual([["duplicate", "file"]]);
    expect(view.fileCount).toBe(2);
  });

  it("keeps an empty folder list empty", () => {
    expect(buildFileBrowserTreeInput([])).toEqual({
      paths: [],
      entryKinds: new Map(),
      fileCount: 0,
    });
  });
});
