import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Fiber from "effect/Fiber";
import * as Exit from "effect/Exit";
import * as PlatformError from "effect/PlatformError";

import { readGitRefWorktrees } from "./gitRefWorktrees.ts";

it.effect("does not probe detached, bare, or unattached branch records", () =>
  Effect.gen(function* () {
    const result = yield* readGitRefWorktrees(
      "worktree /detached\ndetached\n\nworktree /only-bare\nbare\n\nbranch refs/heads/ignored",
      { stat: () => Effect.die("must not stat branchless records") },
    );
    assert.deepEqual([...result], []);
  }),
);

it.effect("uses the same failure handling for one associated path", () =>
  Effect.gen(function* () {
    const paths: string[] = [];
    const result = yield* readGitRefWorktrees("worktree /missing path\nbranch refs/heads/main", {
      stat: (path) =>
        Effect.suspend(() => {
          paths.push(path);
          return Effect.fail(
            PlatformError.systemError({
              _tag: "NotFound",
              module: "FileSystem",
              method: "stat",
              pathOrDescriptor: path,
            }),
          );
        }),
    });
    assert.deepEqual(paths, ["/missing path"]);
    assert.deepEqual([...result], []);
  }),
);

it.effect("limits simultaneous stats and keeps the last existing path in Git order", () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const existing = yield* fileSystem.stat(process.cwd());
    const initialWave = yield* Deferred.make<void>();
    const resumeLater = yield* Deferred.make<void>();
    const completeSecond = yield* Deferred.make<void>();
    const resumeFirst = yield* Deferred.make<void>();
    let active = 0;
    let peak = 0;
    const started: string[] = [];
    const records = Array.from(
      { length: 9 },
      (_, index) =>
        `worktree /tree-${index}\nHEAD 123\nbranch refs/heads/${index < 3 ? "repeat" : index}\n`,
    ).join("\n");
    const reading = yield* readGitRefWorktrees(records, {
      stat: (path) =>
        Effect.gen(function* () {
          started.push(path);
          active += 1;
          peak = Math.max(peak, active);
          if (active === 4) yield* Deferred.succeed(initialWave, undefined);
          yield* Deferred.await(path === "/tree-0" ? resumeFirst : resumeLater);
          if (path === "/tree-1") yield* Deferred.succeed(completeSecond, undefined);
          if (path === "/tree-2") {
            return yield* PlatformError.systemError({
              _tag: "PermissionDenied",
              module: "FileSystem",
              method: "stat",
              pathOrDescriptor: path,
            });
          }
          return existing;
        }).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              active -= 1;
            }),
          ),
        ),
    }).pipe(Effect.forkScoped);

    yield* Deferred.await(initialWave);
    assert.deepEqual(started, ["/tree-0", "/tree-1", "/tree-2", "/tree-3"]);
    yield* Deferred.succeed(resumeLater, undefined);
    yield* Deferred.await(completeSecond);
    yield* Deferred.succeed(resumeFirst, undefined);
    const refs = yield* Fiber.join(reading);

    assert.equal(peak, 4);
    assert.equal(active, 0);
    assert.equal(started.length, 9);
    assert.deepEqual(
      [...refs],
      [
        ["repeat", "/tree-1"],
        ...Array.from({ length: 6 }, (_, i) => [String(i + 3), `/tree-${i + 3}`]),
      ],
    );
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("cancels the four in-flight stats without starting pending paths", () =>
  Effect.gen(function* () {
    const concurrent = yield* Deferred.make<void>();
    const started: string[] = [];
    const pending = new Set<string>();
    const worktrees = Array.from(
      { length: 8 },
      (_, i) => `worktree /worktree-${i}\nbranch refs/heads/branch-${i}\n`,
    ).join("\n");

    const lookup = yield* readGitRefWorktrees(worktrees, {
      stat: (path) =>
        Effect.acquireUseRelease(
          Effect.sync(() => {
            started.push(path);
            pending.add(path);
          }),
          () =>
            Effect.gen(function* () {
              if (pending.size === 4) yield* Deferred.succeed(concurrent, undefined);
              return yield* Effect.never;
            }),
          () => Effect.sync(() => pending.delete(path)),
        ),
    }).pipe(Effect.forkScoped);

    yield* Deferred.await(concurrent);
    assert.equal(started.length, 4);
    yield* Fiber.interrupt(lookup);
    assert.isTrue(Exit.isFailure(yield* Fiber.await(lookup)));
    assert.deepEqual([...pending], []);
    assert.equal(started.length, 4);
  }),
);
