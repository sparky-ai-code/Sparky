import { afterEach, describe, expect, it } from "vite-plus/test";

import { indexPatch, pinPatch } from "./patchIndex.ts";
import {
  bindRange,
  clearReadingSessions,
  rememberReading,
  resumeReading,
  toggleHunk,
} from "./readingSession.ts";

const request = {
  account: "dev",
  pullRequest: "example/dashboard#12",
  diff: "diff --git a/solar b/solar\n--- a/solar\n+++ b/solar\n@@ -1 +1 @@\n-20\n+23\n",
  baseSha: "1".repeat(40),
  headSha: "2".repeat(40),
  changedFiles: 1,
  indexedFiles: 1,
};
const range = {
  scope: JSON.stringify([request.account, request.pullRequest]),
  diff: request.diff,
  base: request.baseSha,
  head: request.headSha,
};
afterEach(clearReadingSessions);

describe("local PR reading progress", () => {
  it("requires a known account and both commit identifiers to bind read marks", () => {
    expect(bindRange(request)).toEqual(range);
    expect(bindRange({ ...request, account: null })).toBeNull();
    expect(bindRange({ ...request, baseSha: undefined })).toBeNull();
    expect(bindRange({ ...request, headSha: "HEAD" })).toBeNull();
  });

  it("does not offer a comparison when the file count is absent or incomplete", () => {
    expect(bindRange({ ...request, changedFiles: 2 })).toBeNull();
    expect(bindRange({ ...request, changedFiles: undefined })).toBeNull();
    expect(bindRange({ ...request, indexedFiles: 0, changedFiles: 0 })).toBeNull();
  });

  it("restores an explicitly selected hunk after visiting another PR without auto-reading it", () => {
    const opened = resumeReading(range);
    rememberReading({ ...opened, file: 12, hunk: 2 });
    rememberReading(resumeReading({ ...range, scope: "elsewhere" }));
    const restored = resumeReading(range);
    expect(restored).toMatchObject({ file: 12, hunk: 2 });
    expect(restored.read.size).toBe(0);
  });

  it("only toggles one explicitly selected hunk and supports undo", () => {
    const old = toggleHunk(resumeReading(range), 1);
    const marked = toggleHunk(old, 0);
    expect([...old.read]).toEqual([1]);
    expect([...marked.read]).toEqual([1, 0]);
    expect([...toggleHunk(marked, 1).read]).toEqual([0]);
  });

  it("resets read marks on a base-only rebase while retaining a comparison pin", () => {
    const pin = pinPatch(indexPatch(range.diff), range.base, range.head);
    rememberReading({ ...toggleHunk(resumeReading(range), 0), pin });
    const after = resumeReading({ ...range, base: "3".repeat(40) });
    expect(after.read.size).toBe(0);
    expect(after.pin).toBe(pin);
  });

  it("forces a new read on edited bytes or head drift even for the same path", () => {
    rememberReading(toggleHunk(resumeReading(range), 0));
    expect(resumeReading({ ...range, head: "3".repeat(40) }).read.size).toBe(0);
    expect(resumeReading({ ...range, diff: range.diff.replace("+23", "+25") }).read.size).toBe(0);
  });

  it("does not transfer progress across users repositories or PR numbers", () => {
    rememberReading(toggleHunk(resumeReading(range), 0));
    for (const change of [
      { account: "someone" },
      { pullRequest: "other/dashboard#12" },
      { pullRequest: "example/dashboard#13" },
    ]) {
      const other = bindRange({ ...request, ...change });
      expect(other && resumeReading(other).read.size).toBe(0);
    }
  });

  it("drops old marks after disconnect and bounds retained comparisons", () => {
    rememberReading(toggleHunk(resumeReading(range), 0));
    for (let i = 0; i < 20; i++) rememberReading(resumeReading({ ...range, scope: `test${i}` }));
    expect(resumeReading(range).read.size).toBe(0);
    rememberReading(toggleHunk(resumeReading(range), 0));
    clearReadingSessions();
    expect(resumeReading(range).read.size).toBe(0);
  });
});
