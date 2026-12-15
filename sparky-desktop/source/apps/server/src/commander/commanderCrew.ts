// @effect-diagnostics nodeBuiltinImport:off
import * as NodePath from "node:path";

import {
  CommanderError,
  type CommanderActivityListInput,
  type CommanderActivityListResult,
  type CommanderCrewMember,
} from "@sparky/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/unstable/sql/SqlClient";

import { commanderCall } from "./commanderService.ts";
import type { CommanderStore } from "./commanderStore.ts";
import { readCommanderTargets } from "./triggerStore.ts";

const encodeTargets = Schema.encodeEffect(
  Schema.fromJsonString(
    Schema.Array(
      Schema.Struct({ id: Schema.String, kind: Schema.Literals(["background", "watched"]) }),
    ),
  ),
);

const crewReadError = () =>
  new CommanderError({
    operation: "activity.crew",
    reason: "storage",
    message: "Could not read crew status.",
  });

/**
 * One bounded-column projection for the entire roster, never N thread-detail
 * requests. A watch cannot grant access to a private worker. The parent must
 * still be a visible, active Commander; its private crew stays in-project.
 */
export const readCommanderActivity = (
  store: Pick<CommanderStore, "get" | "listActivity">,
  stateDir: string,
  input: CommanderActivityListInput,
) =>
  Effect.gen(function* () {
    const id = input.threadId;
    const activity = yield* commanderCall("activity.list", () =>
      store.listActivity(id, input.limit),
    );
    if (!input.includeCrew) return { entries: activity } satisfies CommanderActivityListResult;

    // The historic activity log can contain a raw inbox error in note. Do not
    // pass that through to a continuously visible status board.
    const entries = activity.map((entry) =>
      entry.inboxMessageId !== undefined && entry.note
        ? { ...entry, note: "The Commander could not process this message." }
        : entry,
    );

    const targets = yield* commanderCall("activity.crew", async () => {
      if (!(await store.get(id))?.active) return [];
      return readCommanderTargets(NodePath.join(stateDir, "commanders"), id);
    });
    if (targets.length === 0) return { entries, crew: [] } satisfies CommanderActivityListResult;

    const targetsJson = yield* encodeTargets(targets).pipe(Effect.mapError(crewReadError));
    const sql = yield* SqlClient.SqlClient;
    const crew = yield* sql<CommanderCrewMember>`
      SELECT t.thread_id AS threadId, t.title,
             CASE WHEN json_valid(t.model_selection_json)
               THEN COALESCE(json_extract(t.model_selection_json, '$.model'), '') ELSE '' END AS model,
             MAX(t.updated_at, COALESCE(s.updated_at, t.updated_at)) AS updatedAt,
             CASE WHEN t.hidden = 1 THEN 'background' ELSE 'watched' END AS kind,
             CASE
               WHEN t.pending_approval_count > 0 THEN 'approval'
               WHEN t.pending_user_input_count > 0 THEN 'input'
               WHEN s.status = 'error' THEN 'failed'
               WHEN s.status = 'starting' THEN 'starting'
               WHEN s.status = 'running' AND s.active_turn_id IS NOT NULL THEN 'running'
               WHEN turn.state = 'error' THEN 'failed'
               WHEN t.interaction_mode = 'plan' AND t.has_actionable_proposed_plan = 1 THEN 'review'
               WHEN turn.state = 'completed' THEN 'done'
               WHEN turn.state = 'interrupted' OR s.status IN ('stopped', 'interrupted') THEN 'stopped'
               ELSE 'idle'
             END AS status
      FROM json_each(${targetsJson}) AS target
      JOIN projection_threads AS t ON t.thread_id = json_extract(target.value, '$.id')
      JOIN projection_threads AS parent ON parent.thread_id = ${id}
      LEFT JOIN projection_thread_sessions AS s ON s.thread_id = t.thread_id
      LEFT JOIN projection_turns AS turn ON turn.thread_id = t.thread_id AND turn.turn_id = t.latest_turn_id
      WHERE parent.hidden = 0 AND parent.deleted_at IS NULL AND parent.archived_at IS NULL
        AND t.deleted_at IS NULL AND t.archived_at IS NULL AND t.thread_id <> parent.thread_id
        AND (t.hidden = 0 OR (
          json_extract(target.value, '$.kind') = 'background' AND t.project_id = parent.project_id
        ))
      ORDER BY updatedAt DESC, t.thread_id
    `.pipe(Effect.mapError(crewReadError));
    return { entries, crew } satisfies CommanderActivityListResult;
  });
