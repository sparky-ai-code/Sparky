import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import { ServerConfig } from "../config.ts";
import * as GitVcsDriver from "./GitVcsDriver.ts";
import { makeWorktreeQueue, isWorktreeLockContention } from "./WorktreeQueue.ts";

const layer = GitVcsDriver.layer.pipe(
  Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "sparky-burst-" })),
  Layer.provideMerge(NodeServices.layer),
);

it.layer(layer)("Parallel Git worktrees", (it) => {
  it.effect("launches twenty isolated checkouts with duplicate and colliding branch labels", () =>
    Effect.gen(function* () {
      const driver = yield* GitVcsDriver.GitVcsDriver;
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "burst-repo-" });
      const git = (dir: string, ...args: string[]) =>
        driver
          .execute({ cwd: dir, args, operation: "fixture" })
          .pipe(Effect.map((r) => r.stdout.trim()));
      yield* git(cwd, "init", "-b", "main");
      yield* git(
        cwd,
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.invalid",
        "commit",
        "--allow-empty",
        "-m",
        "start",
      );
      const base = yield* git(cwd, "rev-parse", "HEAD");
      const results = yield* Effect.forEach(
        Array.from({ length: 20 }, (_, i) => i),
        (i) =>
          driver.createWorktree({
            cwd,
            path: null,
            refName: "main",
            newRefName: i % 2 ? "fix/ui" : "fix-ui",
            baseRefName: "main",
          }),
        { concurrency: "unbounded" },
      );
      assert.equal(new Set(results.map((r) => r.worktree.path)).size, 20);
      assert.equal(new Set(results.map((r) => r.worktree.refName)).size, 20);
      for (const { worktree } of results) {
        assert.equal(yield* git(worktree.path, "rev-parse", "HEAD"), base);
        assert.equal(yield* git(worktree.path, "branch", "--show-current"), worktree.refName);
        assert.equal(
          yield* git(worktree.path, "config", `branch.${worktree.refName}.gh-merge-base`),
          "main",
        );
        yield* fs.writeFileString(path.join(worktree.path, "owner"), worktree.refName);
      }
      assert.equal((yield* git(cwd, "branch", "--list")).split("\n").length, 21);
      assert.isFalse(yield* fs.exists(path.join(cwd, "owner")));
    }),
  );
});

it.effect("shares the pinned base only during an overlapping burst", () =>
  Effect.gen(function* () {
    const queue = makeWorktreeQueue();
    let resolutions = 0;
    const run = () =>
      queue("repo", (bases) =>
        Effect.gen(function* () {
          const base = bases.get("main") ?? String(++resolutions);
          bases.set("main", base);
          yield* Effect.yieldNow;
          return base;
        }),
      );
    const values = yield* Effect.all([run(), run(), run()], { concurrency: "unbounded" });
    assert.deepEqual(values, ["1", "1", "1"]);
    assert.equal(yield* run(), "2");
  }),
);

it.effect("interrupts a queued launch without touching its repository or leaking capacity", () =>
  Effect.gen(function* () {
    const queue = makeWorktreeQueue(2);
    const busy = yield* Deferred.make<void>();
    const release = yield* Deferred.make<void>();
    const owner = yield* Effect.forkChild(
      queue("same", () =>
        Deferred.succeed(busy, undefined).pipe(Effect.andThen(Deferred.await(release))),
      ),
    );
    yield* Deferred.await(busy);
    let attempted = false;
    const waiting = yield* Effect.forkChild(
      queue("same", () =>
        Effect.sync(() => {
          attempted = true;
        }),
      ),
    );
    yield* Effect.yieldNow;
    assert.equal(yield* queue("other", () => Effect.succeed("ready")), "ready");
    yield* Fiber.interrupt(waiting);
    yield* Deferred.succeed(release, undefined);
    yield* Fiber.join(owner);
    assert.isFalse(attempted);
    assert.equal(yield* queue("same", () => Effect.succeed("available")), "available");
  }),
);

it("retries only positively identified lock contention", () => {
  assert.isTrue(
    isWorktreeLockContention("error: could not lock config file .git/config: File exists"),
  );
  assert.isTrue(
    isWorktreeLockContention(
      "fatal: cannot lock ref 'refs/heads/demo': Unable to create 'demo.lock': File exists",
    ),
  );
  assert.isFalse(isWorktreeLockContention("fatal: 'folder' already exists"));
  assert.isFalse(
    isWorktreeLockContention("error: could not lock config file .git/config: Permission denied"),
  );
});
