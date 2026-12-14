// @effect-diagnostics nodeBuiltinImport:off
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeOS from "node:os";
import { ProviderInstanceId } from "@sparky/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/unstable/sql/SqlClient";
import { describe, expect, it } from "@effect/vitest";

import {
  assignmentIntent,
  claimAssignment,
  recordAssignmentState,
} from "./CommanderAssignments.ts";
import { runMigrations } from "./Migrations.ts";
import * as Sqlite from "./NodeSqliteClient.ts";

const encodeUnknownJson = Schema.encodeUnknownEffect(Schema.UnknownFromJsonString);

const resolved = {
  title: "Implement",
  prompt: "Implement the data parser",
  modelSelection: { instanceId: ProviderInstanceId.make("local"), model: "small" },
  runtimeMode: "approval-required",
  interactionMode: "default",
  branch: "main",
  workspaceRoot: "/work",
};
const base = {
  environmentId: "env",
  commanderId: "cmd",
  projectId: "project",
  assignmentId: "task",
  attempt: 1,
  workerId: "worker",
  intentHash: assignmentIntent(resolved),
};
const run = <A, E>(work: Effect.Effect<A, E, SqlClient.SqlClient>) =>
  Effect.andThen(runMigrations(), work).pipe(Effect.provide(Sqlite.layerMemory()));

describe("Commander assignment ledger", () => {
  it.effect(
    "upgrades a version 41 database without touching existing inbox or heartbeat rows",
    () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* runMigrations({ toMigrationInclusive: 41 });
        yield* sql`INSERT INTO thread_agent_inbox VALUES ('inbox','cmd','worker','env','hello','now')`;
        yield* sql`INSERT INTO thread_heartbeats VALUES ('cmd','update',60,1,1,'next','now','now',null,null)`;
        yield* runMigrations();
        expect(yield* sql`SELECT message FROM thread_agent_inbox`).toEqual([{ message: "hello" }]);
        expect(yield* sql`SELECT prompt FROM thread_heartbeats`).toEqual([{ prompt: "update" }]);
        expect(yield* runMigrations()).toEqual([]);
        expect(yield* claimAssignment(base)).toMatchObject({ kind: "claimed" });
      }).pipe(Effect.provide(Sqlite.layerMemory())),
  );

  it.effect(
    "admits six distinct same-title assignments once across racing schedulers and four replays",
    () =>
      Effect.gen(function* () {
        const dir = yield* Effect.promise(() =>
          NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "sparky-assignments-")),
        );
        const filename = NodePath.join(dir, "assignments.sqlite");
        const open = <A, E>(work: Effect.Effect<A, E, SqlClient.SqlClient>) =>
          work.pipe(Effect.provide(Sqlite.layer({ filename })));
        try {
          yield* open(runMigrations());
          const started: string[] = [];
          const scheduler = (id: string) =>
            open(
              Effect.gen(function* () {
                const workers = new Set<string>();
                for (let replay = 0; replay < 4; replay += 1) {
                  for (let job = 0; job < 6; job += 1) {
                    const result = yield* claimAssignment({
                      ...base,
                      assignmentId: "row-" + job,
                      workerId: id + "-" + replay + "-" + job,
                    });
                    if (result.kind === "claimed") {
                      started.push(result.workerId);
                      yield* recordAssignmentState(result.workerId, "running");
                    }
                    if (result.kind === "at-capacity")
                      throw new Error("Unexpected capacity limit.");
                    workers.add(result.workerId);
                  }
                }
                return workers;
              }),
            );
          const [left, right] = yield* Effect.all([scheduler("left"), scheduler("right")], {
            concurrency: 2,
          });
          expect(started).toHaveLength(6);
          expect(left).toEqual(new Set(started));
          expect(right).toEqual(left);
          const restart = yield* open(
            claimAssignment({ ...base, assignmentId: "row-0", workerId: "restart" }),
          );
          expect(restart).toMatchObject({ kind: "existing", state: "running" });
          if (restart.kind === "at-capacity") throw new Error("Missing worker on replay.");
          expect(left.has(restart.workerId)).toBe(true);
        } finally {
          yield* Effect.promise(() => NodeFSP.rm(dir, { recursive: true, force: true }));
        }
      }),
  );

  it.effect("keeps a lost dispatch acknowledgement reserved and refuses to replace it", () =>
    run(
      Effect.gen(function* () {
        yield* claimAssignment(base);
        expect(yield* claimAssignment({ ...base, workerId: "new" })).toMatchObject({
          kind: "existing",
          state: "reserved",
          workerId: "worker",
        });
        expect(
          yield* Effect.flip(claimAssignment({ ...base, workerId: "next", attempt: 2 })),
        ).toMatchObject({ _tag: "AssignmentConflict" });
        expect(yield* recordAssignmentState("unrelated", "failed")).toBe(false);
      }),
    ),
  );

  it.effect(
    "requires a consecutive explicit attempt after failure and ignores superseded outcomes",
    () =>
      run(
        Effect.gen(function* () {
          const next = { ...base, workerId: "new", attempt: 2 };
          expect(yield* Effect.flip(claimAssignment(next))).toMatchObject({
            _tag: "AssignmentConflict",
          });
          yield* claimAssignment(base);
          yield* recordAssignmentState("worker", "running");
          expect(yield* Effect.flip(claimAssignment(next))).toMatchObject({
            _tag: "AssignmentConflict",
          });
          yield* recordAssignmentState("worker", "failed");
          expect(yield* Effect.flip(claimAssignment({ ...next, attempt: 3 }))).toMatchObject({
            _tag: "AssignmentConflict",
          });
          expect(yield* claimAssignment(next)).toMatchObject({ kind: "claimed", attempt: 2 });
          expect(yield* recordAssignmentState("worker", "finished")).toBe(false);
          expect(yield* recordAssignmentState("worker", "running")).toBe(false);
          expect(yield* claimAssignment(base)).toMatchObject({
            kind: "existing",
            attempt: 2,
            workerId: "new",
            state: "reserved",
          });
        }),
      ),
  );

  it.effect("never overwrites an early finish or admits another attempt after success", () =>
    run(
      Effect.gen(function* () {
        yield* claimAssignment(base);
        expect(yield* recordAssignmentState("worker", "finished")).toBe(true);
        expect(yield* recordAssignmentState("worker", "running")).toBe(false);
        expect(yield* recordAssignmentState("worker", "failed")).toBe(false);
        expect(
          yield* Effect.flip(claimAssignment({ ...base, attempt: 2, workerId: "new" })),
        ).toMatchObject({ _tag: "AssignmentConflict" });
        expect(yield* claimAssignment(base)).toMatchObject({ state: "finished" });
      }),
    ),
  );

  it.effect(
    "binds replay identity to the resolved workspace, model, permissions and original prompt",
    () =>
      run(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* claimAssignment(base);
          for (const changed of [
            { branch: "other" },
            { workspaceRoot: "/elsewhere" },
            { runtimeMode: "full-access" },
            { prompt: "different task" },
            { modelSelection: { ...resolved.modelSelection, model: "other" } },
          ]) {
            const replay = { ...base, intentHash: assignmentIntent({ ...resolved, ...changed }) };
            expect(yield* Effect.flip(claimAssignment(replay))).toMatchObject({
              _tag: "AssignmentConflict",
            });
          }
          const rows = yield* sql`SELECT * FROM commander_assignments`;
          expect(rows).toHaveLength(1);
          expect(yield* encodeUnknownJson(rows)).not.toContain(resolved.prompt);
        }),
      ),
  );

  it.effect(
    "scopes assignment identity to the originating environment, Commander and project",
    () =>
      run(
        Effect.gen(function* () {
          yield* claimAssignment(base);
          for (const key of ["environmentId", "commanderId", "projectId"]) {
            const result = yield* claimAssignment({ ...base, [key]: "other", workerId: key });
            expect(result).toMatchObject({ kind: "claimed", workerId: key });
          }
          expect(yield* claimAssignment(base)).toMatchObject({
            kind: "existing",
            workerId: "worker",
          });
        }),
      ),
  );
});
