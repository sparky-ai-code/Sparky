import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import { ServerConfig } from "../config.ts";
import * as GitVcsDriver from "./GitVcsDriver.ts";
import { parseCleanupStatus, worktreeError } from "./WorktreeSafety.ts";

const layer = GitVcsDriver.layer.pipe(
  Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "sparky-cleanup-" })),
  Layer.provideMerge(NodeServices.layer),
);

// Short-lived local repositories only. No remote is contacted.
const checkout = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const driver = yield* GitVcsDriver.GitVcsDriver;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "worktree-care-" });
  const cwd = path.join(root, "repo");
  const folder = path.join(root, "branch with spaces");
  yield* fs.makeDirectory(cwd);
  const run = (dir: string, ...args: string[]) =>
    driver
      .execute({ operation: "fixture", cwd: dir, args })
      .pipe(Effect.map((r) => r.stdout.trim()));
  const write = (name: string, text: string) => fs.writeFileString(path.join(folder, name), text);
  const read = (name: string) => fs.readFileString(path.join(folder, name));
  yield* run(cwd, "init", "-b", "main");
  yield* run(cwd, "config", "user.name", "Test");
  yield* run(cwd, "config", "user.email", "local@example.invalid");
  yield* fs.makeDirectory(path.join(cwd, "lib"));
  yield* fs.writeFileString(path.join(cwd, ".gitignore"), "cache/\n");
  yield* fs.writeFileString(path.join(cwd, "lib", "tracked"), "base");
  yield* run(cwd, "add", ".");
  yield* run(cwd, "commit", "-m", "base");
  const input = { cwd, path: folder };
  yield* driver.createWorktree({ ...input, refName: "main", newRefName: "demo" });
  return { fs, path, driver, cwd, folder, input, run, write, read };
});

it.layer(layer)("Worktree cleanup", (it) => {
  it.effect(
    "counts partially staged edits, untracked paths and ignored entries without copying them",
    () =>
      Effect.gen(function* () {
        const { driver, folder, input, run, write, read, fs, path } = yield* checkout;
        yield* write("lib/tracked", "staged");
        yield* run(folder, "add", "lib/tracked");
        yield* write("lib/tracked", "modified after stage");
        yield* write("new file", "untracked");
        yield* fs.makeDirectory(path.join(folder, "cache"));
        yield* write("cache/private", "ignored");
        const status = yield* driver.inspectWorktree(input);
        assert.deepInclude(status, {
          staged: 1,
          unstaged: 1,
          untracked: 1,
          ignored: 1,
          ahead: null,
        });
        assert.isNotNull(status.blocked);
        yield* driver.removeWorktree(input).pipe(Effect.flip);
        assert.equal(yield* run(folder, "show", ":lib/tracked"), "staged");
        assert.equal(yield* read("lib/tracked"), "modified after stage");
        assert.equal(yield* read("new file"), "untracked");
        assert.equal(yield* read("cache/private"), "ignored");
        assert.equal(yield* run(folder, "for-each-ref", "refs/sparky"), "");
      }),
  );

  it.effect("keeps ignored nested checkouts even when ordinary Git status is empty", () =>
    Effect.gen(function* () {
      const { driver, folder, input, run, write, read, fs, path } = yield* checkout;
      const inner = path.join(folder, "cache");
      yield* fs.makeDirectory(inner);
      yield* run(inner, "init", "-b", "nested");
      yield* write("cache/only-copy", "not tracked");
      assert.equal(yield* run(folder, "status", "--porcelain"), "");
      yield* driver.removeWorktree(input).pipe(Effect.flip);
      assert.equal(yield* read("cache/only-copy"), "not tracked");
    }),
  );

  it.effect("detects a nested Git directory inside otherwise clean tracked folders", () =>
    Effect.gen(function* () {
      const { driver, folder, input, run, fs, path } = yield* checkout;
      const inner = path.join(folder, "lib");
      yield* run(inner, "init", "-b", "nested");
      yield* driver.removeWorktree(input).pipe(Effect.flip);
      assert.isTrue(yield* fs.exists(path.join(inner, ".git")));
    }),
  );

  it.effect("rejects force even on a clean secondary checkout", () =>
    Effect.gen(function* () {
      const { driver, input, read } = yield* checkout;
      const error = yield* driver.removeWorktree({ ...input, force: true }).pipe(Effect.flip);
      assert.include(error.detail, "Forced removal is disabled");
      assert.equal(yield* read("lib/tracked"), "base");
    }),
  );

  it.effect("preserves edits hidden behind assume-unchanged flags", () =>
    Effect.gen(function* () {
      const { driver, input, folder, read, write, run } = yield* checkout;
      yield* run(folder, "update-index", "--assume-unchanged", "lib/tracked");
      yield* write("lib/tracked", "private");
      yield* driver.removeWorktree(input).pipe(Effect.flip);
      assert.equal(yield* read("lib/tracked"), "private");
    }),
  );

  it.effect("protects the primary checkout, locked trees and stale folder names", () =>
    Effect.gen(function* () {
      const { driver, input, cwd, run, folder, read } = yield* checkout;
      yield* driver.removeWorktree({ cwd, path: cwd }).pipe(Effect.flip);
      yield* driver.removeWorktree({ cwd, path: "branch with spaces" }).pipe(Effect.flip);
      yield* run(cwd, "worktree", "lock", folder);
      yield* driver.removeWorktree(input).pipe(Effect.flip);
      assert.equal(yield* read("lib/tracked"), "base");
    }),
  );

  it.effect("rechecks the pinned revision and preserves local-only commits", () =>
    Effect.gen(function* () {
      const { driver, input, folder, run, read, write } = yield* checkout;
      yield* run(folder, "branch", "--set-upstream-to=main");
      const expected = yield* driver.inspectWorktree(input);
      yield* write("lib/tracked", "local");
      yield* run(folder, "commit", "-am", "local changes");
      assert.equal((yield* driver.inspectWorktree(input)).ahead, 1);
      yield* driver.removeWorktree({ ...input, expected }).pipe(Effect.flip);
      assert.equal(yield* read("lib/tracked"), "local");
    }),
  );

  it.effect("rechecks active owners and refuses unknown ownership before removal", () =>
    Effect.gen(function* () {
      const { driver, input, folder, path, read } = yield* checkout;
      yield* driver
        .removeWorktree(input, Effect.succeed([path.join(folder, "lib")]))
        .pipe(Effect.flip);
      yield* driver
        .removeWorktree(input, Effect.fail(worktreeError(input.cwd, "Unavailable")))
        .pipe(Effect.flip);
      assert.equal(yield* read("lib/tracked"), "base");
    }),
  );

  it.effect("preserves ignored files created while looking up owners", () =>
    Effect.gen(function* () {
      const { driver, input, fs, path, read, write, folder } = yield* checkout;
      const expected = yield* driver.inspectWorktree(input);
      const pending = fs.makeDirectory(path.join(folder, "cache")).pipe(
        Effect.andThen(write("cache/late", "new private file")),
        Effect.as([]),
        Effect.mapError(() => worktreeError(input.cwd, "fixture setup failed")),
      );
      yield* driver.removeWorktree({ ...input, expected }, pending).pipe(Effect.flip);
      assert.equal(yield* read("cache/late"), "new private file");
    }),
  );

  it.effect(
    "restores a clean checkout to its original branch and saves the exact recovery commit",
    () =>
      Effect.gen(function* () {
        const { driver, input, folder, run, cwd, read, fs } = yield* checkout;
        const expected = yield* driver.inspectWorktree(input);
        assert.isNull(expected.blocked);
        yield* driver.removeWorktree({ ...input, expected }, Effect.succeed([cwd]));
        assert.isFalse(yield* fs.exists(folder));
        assert.equal(
          yield* run(cwd, "rev-parse", `refs/sparky/recovered-worktrees/${expected.head}`),
          expected.head,
        );
        yield* driver.createWorktree({
          ...input,
          refName: expected.refName,
          restoreHead: expected.head,
        });
        assert.equal(yield* run(folder, "rev-parse", "HEAD"), expected.head);
        assert.equal(yield* run(folder, "branch", "--show-current"), "demo");
        assert.equal(yield* read("lib/tracked"), "base");
      }),
  );

  it.effect("never restores over a newly occupied folder or a moved branch", () =>
    Effect.gen(function* () {
      const { driver, input, folder, run, cwd, read, write, fs } = yield* checkout;
      const expected = yield* driver.inspectWorktree(input);
      const restore = { ...input, refName: expected.refName, restoreHead: expected.head };
      yield* driver.removeWorktree({ ...input, expected });
      yield* run(cwd, "commit", "--allow-empty", "-m", "next");
      yield* run(cwd, "branch", "-f", "demo", "HEAD");
      yield* driver.createWorktree(restore).pipe(Effect.flip);
      assert.isFalse(yield* fs.exists(folder));
      yield* run(cwd, "branch", "-f", "demo", expected.head);
      yield* fs.makeDirectory(folder);
      yield* write("only-copy", "preserve");
      yield* driver.createWorktree(restore).pipe(Effect.flip);
      assert.equal(yield* read("only-copy"), "preserve");
    }),
  );
});

it("rejects truncated or unknown porcelain instead of reporting a clean tree", () => {
  const valid = `# branch.oid ${"a".repeat(40)}\0# branch.head demo\0`;
  assert.isNull(parseCleanupStatus(valid + "? partial"));
  assert.isNull(parseCleanupStatus(valid + "unknown format\0"));
  assert.equal(parseCleanupStatus(valid + "? line\nbreak\0")?.untracked, 1);
});
