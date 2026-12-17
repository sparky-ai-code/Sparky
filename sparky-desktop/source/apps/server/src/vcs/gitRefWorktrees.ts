import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import * as Fiber from "effect/Fiber";

const WORKTREE_PATH_PREFIX = "worktree ";
const BRANCH_PREFIX = "branch refs/heads/";
const STAT_CONCURRENCY = 4;

interface Worktree {
  readonly path: string;
  readonly branches: string[];
}

export const readGitRefWorktrees = Effect.fn("readGitRefWorktrees")(function* (
  stdout: string,
  fileSystem: Pick<FileSystem.FileSystem, "stat">,
) {
  const worktrees: Worktree[] = [];
  let current: Worktree | undefined;
  for (const line of stdout.split("\n")) {
    if (line.startsWith(WORKTREE_PATH_PREFIX)) {
      const path = line.slice(WORKTREE_PATH_PREFIX.length);
      current = path ? { path, branches: [] } : undefined;
    } else if (line.length === 0) {
      current = undefined;
    } else if (current && line.startsWith(BRANCH_PREFIX)) {
      if (current.branches.length === 0) worktrees.push(current);
      current.branches.push(line.slice(BRANCH_PREFIX.length));
    }
  }

  const refs = new Map<string, string>();
  if (worktrees.length === 0) return refs;

  const exists = (path: string) =>
    fileSystem.stat(path).pipe(
      Effect.as(true),
      Effect.orElseSucceed(() => false),
    );
  const only = worktrees[0]!;
  if (worktrees.length === 1) {
    if (yield* exists(only.path)) {
      for (const branch of only.branches) refs.set(branch, only.path);
    }
    return refs;
  }

  // Collect results in Git's order, not in the order the filesystem answered.
  // The last existing path for a repeated branch must still win.
  const found: boolean[] = [];
  let next = 0;
  const worker = Effect.gen(function* () {
    while (next < worktrees.length) {
      const index = next++;
      found[index] = yield* exists(worktrees[index]!.path);
    }
  });
  // Own the whole worker pool for this listing. On cancellation, signal all
  // workers before waiting for cleanup so none pick up pending paths.
  yield* Effect.acquireUseRelease(
    Effect.forEach(Array.from({ length: Math.min(worktrees.length, STAT_CONCURRENCY) }), () =>
      Effect.forkDetach(worker),
    ),
    (workers) => Effect.forEach(workers, Fiber.join, { concurrency: "unbounded", discard: true }),
    Fiber.interruptAll,
  );
  for (const [index, { path, branches }] of worktrees.entries()) {
    if (!found[index]) continue;
    for (const branch of branches) refs.set(branch, path);
  }
  return refs;
});
