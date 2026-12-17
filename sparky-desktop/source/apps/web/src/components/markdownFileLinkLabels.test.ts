import { describe, expect, it } from "vite-plus/test";

import { buildFileLinkParentSuffixByPath } from "./markdownFileLinkLabels";

describe("Markdown file link parent labels", () => {
  it("distinguishes files that share a basename and their nearest parent segments", () => {
    expect([
      ...buildFileLinkParentSuffixByPath([
        "/app/a/common/src/index.ts",
        "/app/b/common/src/index.ts",
        "E:\\other\\lib\\index.ts",
        "/app/a/layout.ts",
      ]),
    ]).toEqual([
      ["/app/a/common/src/index.ts", "a/common/src"],
      ["/app/b/common/src/index.ts", "b/common/src"],
      ["E:\\other\\lib\\index.ts", "other/lib"],
    ]);
  });

  it("keeps both original path spellings, ignores exact repeats, and skips a parentless link", () => {
    expect([
      ...buildFileLinkParentSuffixByPath([
        "src/index.ts",
        "src/index.ts",
        "src\\index.ts",
        "index.ts",
      ]),
    ]).toEqual([
      ["src/index.ts", "src"],
      ["src\\index.ts", "src"],
    ]);
    expect(buildFileLinkParentSuffixByPath(["/one/unique.ts", "/one/unique.ts"]).size).toBe(0);
  });
});
