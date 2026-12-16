import { it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { afterEach, describe, expect, vi } from "vite-plus/test";

import { getPullRequestDiffMethod } from "./githubPullRequestDiff.ts";

vi.mock("./githubCli.ts", () => ({
  getGitHubOAuthToken: async () => "test-only",
  parseGitHubRepository: () => ({ owner: "example", repo: "solar" }),
}));

const head = { sha: "b".repeat(40) };
const base = { sha: "a".repeat(40) };
const before = { head, base, changed_files: 2 };
const patch = "diff --git a/chart.ts b/chart.ts";

function request(after: unknown, first: unknown = before) {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json(first))
    .mockResolvedValueOnce(new Response(patch))
    .mockResolvedValueOnce(Response.json(after));
  vi.stubGlobal("fetch", fetch);
  return getPullRequestDiffMethod.handler({ repository: "example/solar", number: 4 });
}

afterEach(() => vi.unstubAllGlobals());

describe("GitHub PR comparison receipt", () => {
  it.effect("carries the verified base and head with the exact changed file count", () =>
    Effect.gen(function* () {
      const result = yield* request(before);
      expect(result).toEqual({
        diff: patch,
        changedFiles: 2,
        headSha: head.sha,
        baseSha: base.sha,
        error: null,
      });
    }),
  );

  it.effect("refuses a changed base even when the PR head stayed fixed", () =>
    Effect.gen(function* () {
      const result = yield* request({ ...before, base: { sha: "e".repeat(40) } });
      expect(result).toMatchObject({
        diff: null,
        headSha: null,
        error: expect.stringMatching(/changed/),
      });
    }),
  );

  it.effect("refuses head drift during diff delivery", () =>
    Effect.gen(function* () {
      const result = yield* request({ ...before, head: { sha: "d".repeat(40) } });
      expect(result).toMatchObject({ diff: null, error: expect.stringMatching(/changed/) });
    }),
  );

  it.effect("refuses file count drift even with stable commit identifiers", () =>
    Effect.gen(function* () {
      const result = yield* request({ ...before, changed_files: 3 });
      expect(result).toMatchObject({ diff: null, error: expect.stringMatching(/changed/) });
    }),
  );

  it.effect("keeps unbound raw diffs readable without inventing comparison metadata", () =>
    Effect.gen(function* () {
      const incomplete = { head, base: { sha: "unavailable" }, changed_files: -2 };
      const result = yield* request(incomplete, incomplete);
      expect(result).toEqual({ diff: patch, headSha: head.sha, error: null });
    }),
  );
});
