// @effect-diagnostics nodeBuiltinImport:off
import * as NodeCrypto from "node:crypto";
import type { ModelSelection } from "@sparky/contracts";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/unstable/sql/SqlClient";

/** Hash resolved creation inputs, never the tool's raw (possibly omitted) defaults. */
export function assignmentIntent(input: {
  readonly title: string;
  readonly prompt: string;
  readonly modelSelection: ModelSelection;
  readonly runtimeMode: string;
  readonly interactionMode: string;
  readonly branch: string | null;
  readonly workspaceRoot: string | null;
}): string {
  const { modelSelection } = input;
  return NodeCrypto.createHash("sha256")
    .update(
      JSON.stringify([
        input.title.trim(),
        input.prompt.trim(),
        input.workspaceRoot,
        input.branch,
        input.runtimeMode,
        input.interactionMode,
        modelSelection.instanceId,
        modelSelection.model,
        modelSelection.options?.map(({ id, value }) => [id, value]) ?? [],
        modelSelection.contextWindowSource ?? null,
      ]),
    )
    .digest("hex");
}

interface Assignment {
  readonly environmentId: string;
  readonly commanderId: string;
  readonly projectId: string;
  readonly assignmentId: string;
  readonly attempt: number;
  readonly workerId: string;
  readonly intentHash: string;
  readonly workerLimit?: number;
}

interface Receipt {
  readonly worker_id: string;
  readonly attempt: number;
  readonly intent_hash: string;
  readonly state: "reserved" | "running" | "finished" | "failed";
}

export class AssignmentConflict extends Data.TaggedError("AssignmentConflict")<{
  readonly message: string;
}> {}

/**
 * The insert is the election, not a prior SELECT. Only its returning row may
 * dispatch. A lost dispatch response deliberately leaves the reservation in
 * place: we have no proof that the worker didn't start.
 */
export const claimAssignment = (input: Assignment) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const { environmentId, commanderId, projectId, assignmentId, attempt, workerId, intentHash } =
      input;
    const claimed = yield* sql<Receipt>`
      INSERT INTO commander_assignments (
        environment_id, commander_id, project_id, assignment_id, attempt,
        worker_id, intent_hash, state
      )
      SELECT ${environmentId}, ${commanderId}, ${projectId}, ${assignmentId},
             ${attempt}, ${workerId}, ${intentHash}, 'reserved'
      WHERE (${attempt} = 1 OR EXISTS (
        SELECT 1 FROM commander_assignments
        WHERE environment_id = ${environmentId} AND commander_id = ${commanderId}
          AND project_id = ${projectId} AND assignment_id = ${assignmentId}
          AND attempt = ${attempt - 1} AND intent_hash = ${intentHash} AND state = 'failed'
      ))
      AND (${input.workerLimit ?? null} IS NULL OR (
        SELECT COUNT(*) FROM commander_assignments
        WHERE environment_id = ${environmentId} AND commander_id = ${commanderId}
          AND project_id = ${projectId} AND state IN ('reserved','running')
      ) < ${input.workerLimit ?? null})
      ON CONFLICT(environment_id, commander_id, project_id, assignment_id, attempt) DO NOTHING
      RETURNING worker_id, attempt, intent_hash, state
    `;
    if (claimed.length === 1) return { kind: "claimed" as const, workerId, attempt };

    const [latest] = yield* sql<Receipt>`
      SELECT worker_id, attempt, intent_hash, state FROM commander_assignments
      WHERE environment_id = ${environmentId} AND commander_id = ${commanderId}
        AND project_id = ${projectId} AND assignment_id = ${assignmentId}
      ORDER BY attempt DESC LIMIT 1
    `;
    if (latest && latest.intent_hash !== intentHash) {
      return yield* new AssignmentConflict({
        message:
          "That assignment ID already identifies different work. Inspect its original scope before proceeding.",
      });
    }
    if (
      input.workerLimit !== undefined &&
      ((!latest && attempt === 1) || (latest?.state === "failed" && attempt === latest.attempt + 1))
    ) {
      return { kind: "at-capacity" as const };
    }
    if (!latest || attempt > latest.attempt) {
      return yield* new AssignmentConflict({
        message:
          "An assignment starts at attempt 1. Only a confirmed failure permits the next consecutive attempt.",
      });
    }
    return {
      kind: "existing" as const,
      workerId: latest.worker_id,
      attempt: latest.attempt,
      state: latest.state,
    };
  });

/** Compare-and-set by worker id. A fast terminal result must beat a late start acknowledgement. */
export const recordAssignmentState = (workerId: string, state: "running" | "finished" | "failed") =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const rows = yield* sql<{ readonly worker_id: string }>`
      UPDATE commander_assignments SET state = ${state}
      WHERE worker_id = ${workerId}
        AND (state = 'reserved' OR (state = 'running' AND ${state} <> 'running'))
      RETURNING worker_id
    `;
    return rows.length === 1;
  });

/** No transcript, intent hash or cross-Commander data leaves the ledger. */
export const listAssignments = (
  scope: Pick<Assignment, "environmentId" | "commanderId" | "projectId">,
) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const rows = yield* sql<{
      readonly assignment_id: string;
      readonly worker_id: string;
      readonly attempt: number;
      readonly state: Receipt["state"];
    }>`
      SELECT current.assignment_id, current.worker_id, current.attempt, current.state
      FROM commander_assignments AS current
      WHERE current.environment_id = ${scope.environmentId} AND current.commander_id = ${scope.commanderId}
        AND current.project_id = ${scope.projectId}
        AND NOT EXISTS (
          SELECT 1 FROM commander_assignments AS newer
          WHERE newer.environment_id = current.environment_id AND newer.commander_id = current.commander_id
            AND newer.project_id = current.project_id AND newer.assignment_id = current.assignment_id
            AND newer.attempt > current.attempt
        )
    `;
    return rows.map((row) => ({
      assignmentId: row.assignment_id,
      workerId: row.worker_id,
      attempt: row.attempt,
      state: row.state,
    }));
  });
