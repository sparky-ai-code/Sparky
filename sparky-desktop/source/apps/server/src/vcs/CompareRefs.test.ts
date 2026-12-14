import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import { ServerConfig } from "../config.ts";
import * as GitVcsDriver from "./GitVcsDriver.ts";
import { compareRefs } from "./CompareRefs.ts";

const layer = GitVcsDriver.layer.pipe(
  Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "sparky-compare-" })),
  Layer.provideMerge(NodeServices.layer),
);

const fixture = Effect.gen(function* () {
  const driver = yield* GitVcsDriver.GitVcsDriver;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "compare-repo-" });
  const git = (...args: string[]) =>
    driver.execute({ cwd, args, operation: "fixture" }).pipe(Effect.map((r) => r.stdout.trim()));
  const write = (text: string) => fs.writeFileString(path.join(cwd, "index.txt"), text);
  yield* git("init", "-b", "main");
  yield* git("config", "user.name", "Test");
  yield* git("config", "user.email", "test@example.invalid");
  yield* write("base\n");
  yield* git("add", "index.txt");
  yield* git("commit", "-m", "initial");
  const base = yield* git("rev-parse", "HEAD");
  yield* git("switch", "-c", "topic");
  yield* write("topic\n");
  yield* git("commit", "-am", "topic");
  const head = yield* git("rev-parse", "HEAD");
  yield* git("switch", "main");
  yield* write("private staging");
  yield* git("add", "index.txt");
  yield* write("private changes");
  return { git, cwd, driver, base, head };
});

it.layer(layer)("Read-only branch comparison", (it) => {
  it.effect("compares twenty branches without touching HEAD, the index or live files", () =>
    Effect.gen(function* () {
      const { git, cwd, driver, base, head } = yield* fixture;
      const before = yield* git("diff", "HEAD");
      const staged = yield* git("diff", "--cached");
      for (let index = 0; index < 20; index++) {
        const name = `review-${index}`;
        yield* git("branch", name, head);
        const result = yield* compareRefs(driver.execute, { cwd, refName: name, isRemote: false });
        assert.deepInclude(result, { base, head, truncated: false });
        assert.include(result.diff, "+topic");
        assert.notInclude(result.diff, "private");
      }
      assert.equal(yield* git("branch", "--show-current"), "main");
      assert.equal(yield* git("rev-parse", "HEAD"), base);
      assert.equal(yield* git("diff", "HEAD"), before);
      assert.equal(yield* git("diff", "--cached"), staged);
    }),
  );

  it.effect("distinguishes local and remote-tracking refs without fetching or checking out", () =>
    Effect.gen(function* () {
      const { git, cwd, driver, base, head } = yield* fixture;
      yield* git("branch", "origin/topic", base);
      yield* git("update-ref", "refs/remotes/origin/topic", head);
      const target = { cwd, refName: "origin/topic" };
      assert.equal((yield* compareRefs(driver.execute, { ...target, isRemote: false })).head, base);
      assert.equal((yield* compareRefs(driver.execute, { ...target, isRemote: true })).head, head);
      assert.equal(yield* git("branch", "--show-current"), "main");
    }),
  );

  it.effect("fails closed on missing branches instead of falling back to the live diff", () =>
    Effect.gen(function* () {
      const { cwd, driver } = yield* fixture;
      const failure = yield* compareRefs(driver.execute, {
        cwd,
        refName: "missing",
        isRemote: false,
      }).pipe(Effect.flip);
      assert.equal(failure.operation, "GitVcsDriver.compareRefs");
    }),
  );
});
