import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";

import {
  GitCommandError,
  type VcsInspectWorktreeInput,
  type VcsInspectWorktreeResult,
} from "@sparky/contracts";
import type { GitVcsDriver } from "./GitVcsDriver.ts";

type Dependencies = {
  readonly execute: GitVcsDriver["Service"]["execute"];
  readonly fileSystem: FileSystem.FileSystem;
  readonly path: Path.Path;
};

const oidPattern = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

export function worktreeError(cwd: string, detail: string) {
  return new GitCommandError({
    operation: "GitVcsDriver.removeWorktree",
    command: "git",
    cwd,
    argumentCount: 3,
    detail,
  });
}

// No paths or file contents leave the driver. -z plus --no-renames gives one
// record per path, even if the path contains a tab, newline or leading space.
export function parseCleanupStatus(stdout: string) {
  if (!stdout.endsWith("\0")) return null;
  let head = "";
  let refName = "";
  let upstream: string | null = null;
  let ahead: number | null = null;
  let staged = 0;
  let unstaged = 0;
  let untracked = 0;
  let ignored = 0;
  let conflicts = 0;
  for (const record of stdout.slice(0, -1).split("\0")) {
    if (record.startsWith("# branch.oid ")) head = record.slice(13);
    else if (record.startsWith("# branch.head ")) refName = record.slice(14);
    else if (record.startsWith("# branch.upstream ")) upstream = record.slice(18);
    else if (record.startsWith("# branch.ab ")) {
      const match = /^# branch\.ab \+(\d+) -\d+$/.exec(record);
      if (!match) return null;
      ahead = Number(match[1]);
    } else if (record.startsWith("# stash ")) continue;
    else if (record.startsWith("? ")) untracked++;
    else if (record.startsWith("! ")) ignored++;
    else if (record.startsWith("u ")) conflicts++;
    else if (/^1 [A-Z.]{2} /.test(record)) {
      if (record[2] !== ".") staged++;
      if (record[3] !== ".") unstaged++;
    } else return null;
  }
  if (!oidPattern.test(head) || !refName || refName === "(detached)") return null;
  return { head, refName, upstream, ahead, staged, unstaged, untracked, ignored, conflicts };
}

export function makeWorktreeInspector({
  execute,
  fileSystem,
  path,
}: Dependencies): (
  input: VcsInspectWorktreeInput,
) => Effect.Effect<VcsInspectWorktreeResult, GitCommandError> {
  return Effect.fn("GitVcsDriver.inspectWorktree")(function* (input: VcsInspectWorktreeInput) {
    const unsafe = (detail: string) => worktreeError(input.cwd, detail);
    const unknown = () => unsafe("Could not verify the entire checkout. The folder was kept.");
    const read = (cwd: string, args: readonly string[]) =>
      execute({
        operation: "GitVcsDriver.inspectWorktree",
        cwd,
        args,
        maxOutputBytes: 8_000_000,
        env: { GIT_OPTIONAL_LOCKS: "0", GIT_NO_LAZY_FETCH: "1", LC_ALL: "C" },
      }).pipe(
        Effect.flatMap((result) =>
          result.stdoutTruncated || result.stderrTruncated || result.stderr.trim() !== ""
            ? Effect.fail(unknown())
            : Effect.succeed(result.stdout),
        ),
      );
    const canonical = (dir: string) => fileSystem.realPath(dir).pipe(Effect.mapError(unknown));
    // Never let a short suffix, path alias or parent repository stand in for
    // the exact registered secondary checkout supplied by the user.
    if (!path.isAbsolute(input.path)) return yield* unknown();
    const target = yield* canonical(input.path);
    if (path.relative(target, path.resolve(input.path)) !== "") return yield* unknown();

    const listing = yield* read(input.cwd, ["worktree", "list", "--porcelain", "-z"]);
    if (!listing.endsWith("\0\0")) return yield* unknown();
    const records = listing.slice(0, -2).split("\0\0");
    const entries = records
      .slice(1)
      .map((record) => record.split("\0"))
      .filter(
        (row) => row[0]?.startsWith("worktree ") && path.relative(target, row[0].slice(9)) === "",
      );
    const entry = entries[0];
    if (
      entries.length !== 1 ||
      !entry ||
      entry.length !== 3 ||
      !entry[2]?.startsWith("branch refs/heads/")
    ) {
      return yield* unsafe("Only an unlocked, attached secondary worktree can be removed.");
    }

    const common = yield* read(input.cwd, [
      "rev-parse",
      "--path-format=absolute",
      "--git-common-dir",
    ]);
    const metadata = yield* read(target, [
      "rev-parse",
      "--path-format=absolute",
      "--show-toplevel",
      "--git-common-dir",
      "--absolute-git-dir",
    ]);
    const [root, shared, admin, trailing] = metadata.split("\n");
    if (!root || !shared || !admin || trailing !== "" || common.split("\n").length !== 2) {
      return yield* unknown();
    }
    const commonDir = yield* canonical(common.slice(0, -1));
    if (
      path.relative(target, yield* canonical(root)) !== "" ||
      path.relative(commonDir, yield* canonical(shared)) !== "" ||
      path.relative(path.join(commonDir, "worktrees"), path.dirname(yield* canonical(admin))) !== ""
    )
      return yield* unknown();

    const status = parseCleanupStatus(
      yield* read(target, [
        "-c",
        "core.fsmonitor=false",
        "-c",
        "core.untrackedCache=false",
        "status",
        "--porcelain=v2",
        "-z",
        "--branch",
        "--ahead-behind",
        "--untracked-files=all",
        "--ignored=matching",
        "--ignore-submodules=none",
        "--no-renames",
        "--",
      ]),
    );
    if (
      !status ||
      entry[1] !== `HEAD ${status.head}` ||
      entry[2] !== `branch refs/heads/${status.refName}`
    ) {
      return yield* unknown();
    }
    if (
      status.staged ||
      status.unstaged ||
      status.untracked ||
      status.ignored ||
      status.conflicts
    ) {
      return { ...status, blocked: "Local files or changes are still in this folder." };
    }
    if (status.upstream !== null && status.ahead === null) {
      return { ...status, blocked: "The upstream revision could not be verified." };
    }

    // Porcelain may omit a nested .git directory, a submodule or an
    // assume-unchanged/skip-worktree file. Validate every directory against
    // the index without following untracked links or reading file contents.
    const indexed = yield* read(target, ["ls-files", "--stage", "-v", "-z"]);
    const allowed = new Map<string, Set<string>>([["", new Set([".git"])]]);
    if (indexed && !indexed.endsWith("\0")) return yield* unknown();
    for (const item of indexed ? indexed.slice(0, -1).split("\0") : []) {
      const tab = item.indexOf("\t");
      if (tab < 0 || !/^H (100644|100755|120000) [0-9a-f]+ 0$/.test(item.slice(0, tab))) {
        return { ...status, blocked: "Submodule, sparse or unverified index entry." };
      }
      const relative = item.slice(tab + 1);
      if (!relative || relative.includes("\ufffd")) return yield* unknown();
      const parts = relative.split("/");
      let parent = "";
      for (const part of parts) {
        if (!part || part === "." || part === ".." || part.toLowerCase() === ".git")
          return yield* unknown();
        const names = allowed.get(parent) ?? new Set<string>();
        names.add(part);
        allowed.set(parent, names);
        parent = path.join(parent, part);
      }
    }
    for (const [relative, names] of allowed) {
      const directory = path.join(target, relative);
      if (path.relative(directory, yield* canonical(directory)) !== "") return yield* unknown();
      const actual = yield* fileSystem.readDirectory(directory).pipe(Effect.mapError(unknown));
      if (actual.length !== names.size || actual.some((name) => !names.has(name))) {
        return { ...status, blocked: "Nested checkout or files outside the verified index." };
      }
    }
    return { ...status, blocked: null };
  });
}
