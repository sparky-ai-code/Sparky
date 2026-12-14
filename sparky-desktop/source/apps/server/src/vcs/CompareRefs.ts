import * as Effect from "effect/Effect";
import {
  GitCommandError,
  type VcsCompareRefsInput,
  type VcsCompareRefsResult,
} from "@sparky/contracts";
import type { GitVcsDriver } from "./GitVcsDriver.ts";

// Keep this capability narrower than the full driver: no switchRef, worktree
// creation, session control or metadata updates. No fetch in partial clones.
export function compareRefs(
  execute: GitVcsDriver["Service"]["execute"],
  input: VcsCompareRefsInput,
): Effect.Effect<VcsCompareRefsResult, GitCommandError> {
  return Effect.gen(function* () {
    const operation = "GitVcsDriver.compareRefs";
    const run = (args: string[]) =>
      execute({
        operation,
        cwd: input.cwd,
        args,
        maxOutputBytes: 120_000,
        env: { GIT_NO_LAZY_FETCH: "1", GIT_OPTIONAL_LOCKS: "0", LC_ALL: "C" },
      });
    const ref = `refs/${input.isRemote ? "remotes" : "heads"}/${input.refName}`;
    yield* run(["check-ref-format", ref]);
    const resolve = (name: string) =>
      run(["rev-parse", "--verify", "--end-of-options", `${name}^{commit}`]).pipe(
        Effect.flatMap((result) => {
          const sha = result.stdout.trim();
          return !result.stdoutTruncated && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(sha)
            ? Effect.succeed(sha)
            : Effect.fail(
                new GitCommandError({
                  operation,
                  command: "git",
                  cwd: input.cwd,
                  detail: "Cannot pin both revisions.",
                }),
              );
        }),
      );
    const base = yield* resolve("HEAD");
    const head = yield* resolve(ref);
    const patch = yield* run([
      "diff",
      "--no-ext-diff",
      "--no-textconv",
      "--no-color",
      "--no-renames",
      "--ignore-submodules=none",
      base,
      head,
      "--",
    ]);
    return { base, head, diff: patch.stdout, truncated: patch.stdoutTruncated };
  });
}
