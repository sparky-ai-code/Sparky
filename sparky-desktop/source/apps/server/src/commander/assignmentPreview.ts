import * as Schema from "effect/Schema";

export const AssignmentId = Schema.String.check(
  Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,119}$/),
);
export const AssignmentLimit = Schema.Int.check(
  Schema.isGreaterThanOrEqualTo(0),
  Schema.isLessThanOrEqualTo(1000),
);
const Symbols = Schema.Array(
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(160)),
).check(Schema.isMaxLength(20));
const Row = Schema.Struct({
  assignmentId: AssignmentId,
  title: Schema.optional(Schema.String.check(Schema.isMaxLength(200))),
  scope: Schema.optional(Schema.String.check(Schema.isMaxLength(256))),
  after: Schema.optional(Schema.Array(AssignmentId).check(Schema.isMaxLength(32))),
  changes: Schema.optional(Symbols),
  consumes: Schema.optional(Symbols),
  requires: Schema.optional(Schema.Literals(["review", "edit"])),
});
export const AssignmentPreview = Schema.Struct({
  workerLimit: AssignmentLimit,
  providerLimit: Schema.optional(AssignmentLimit),
  rows: Schema.Array(Row).check(Schema.isMaxLength(200)),
  // A reported acceptance has no authority. It can affect only this preview
  // and only for an exact, already finished receipt in the owner's ledger.
  reviewed: Schema.optional(
    Schema.Array(
      Schema.Struct({
        assignmentId: AssignmentId,
        workerId: Schema.String.check(Schema.isMaxLength(128)),
        attempt: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
      }),
    ).check(Schema.isMaxLength(200)),
  ),
});
export type AssignmentPreview = typeof AssignmentPreview.Type;

export interface AssignmentSnapshot {
  readonly assignmentId: string;
  readonly workerId: string;
  readonly attempt: number;
  readonly state: "reserved" | "running" | "finished" | "failed";
}

function checkGraph(rows: AssignmentPreview["rows"]) {
  const byId = new Map(rows.map((row) => [row.assignmentId, row]));
  if (byId.size !== rows.length) return "Duplicate assignment ID.";
  const visiting = new Set<string>();
  const done = new Set<string>();
  const visit = (id: string): boolean => {
    if (visiting.has(id)) return false;
    if (done.has(id)) return true;
    const row = byId.get(id);
    // A dependency absent from this preview may already exist in the ledger.
    if (!row) return true;
    visiting.add(id);
    if (row.after && !row.after.every(visit)) return false;
    visiting.delete(id);
    done.add(id);
    return true;
  };
  return rows.every((row) => visit(row.assignmentId))
    ? null
    : "Dependency cycle. Remove the circular link.";
}

function suggestLinks(rows: AssignmentPreview["rows"]) {
  const producers = new Map<string, Set<string>>();
  for (const row of rows) {
    for (const symbol of row.changes ?? []) {
      const writers = producers.get(symbol) ?? new Set<string>();
      writers.add(row.assignmentId);
      producers.set(symbol, writers);
    }
  }
  const suggestions: Array<{ before: string; after: string; symbol: string }> = [];
  for (const row of rows) {
    for (const symbol of new Set(row.consumes)) {
      for (const writer of producers.get(symbol) ?? []) {
        if (writer === row.assignmentId || row.after?.includes(writer)) continue;
        if (suggestions.length === 50) return { suggestions, truncated: true };
        suggestions.push({ before: writer, after: row.assignmentId, symbol });
      }
    }
  }
  return { suggestions, truncated: false };
}

/**
 * A side-effect-free worksheet over one authorized, current-project ledger.
 * Every slot is counted, even if its row is not in this preview. No chat text
 * or task label acts as a completion event, approval or launch instruction.
 */
export function previewAssignments(
  plan: AssignmentPreview,
  ledger: readonly AssignmentSnapshot[],
  mode: "read-only" | "approval-required" | "edits",
) {
  const problem = checkGraph(plan.rows);
  if (problem) return { kind: "invalid" as const, problem };
  const byId = new Map(ledger.map((item) => [item.assignmentId, item]));
  const reviewed = new Set<string>();
  for (const receipt of plan.reviewed ?? []) {
    const actual = byId.get(receipt.assignmentId);
    if (
      actual?.state === "finished" &&
      actual.workerId === receipt.workerId &&
      actual.attempt === receipt.attempt
    ) {
      reviewed.add(receipt.assignmentId);
    }
  }
  const counts = { reserved: 0, running: 0, finished: 0, failed: 0 };
  for (const item of ledger) counts[item.state] += 1;
  const limit = Math.min(plan.workerLimit, plan.providerLimit ?? plan.workerLimit);
  // All provider instances share this conservative bound. A lost start
  // acknowledgement still holds a slot, even after a server restart.
  const slots = Math.max(0, limit - counts.reserved - counts.running);
  let offered = 0;
  const rows = plan.rows.map((row) => {
    const id = row.assignmentId;
    const existing = byId.get(id);
    const label = { assignmentId: id, title: row.title, scope: row.scope };
    if (existing) return { ...label, ...existing, reviewed: reviewed.has(id) };
    const missing = [];
    if (!row.title?.trim()) missing.push("title");
    if (!row.scope?.trim()) missing.push("scope");
    if (missing.length) return { ...label, state: "invalid", missing };
    const waitingFor = [...new Set(row.after)].filter((dep) => !reviewed.has(dep));
    if (waitingFor.length) return { ...label, state: "blocked", waitingFor };
    if (row.requires === "edit" && mode === "read-only")
      return { ...label, state: "blocked", missing: ["edit access"] };
    const needsApproval = row.requires === "edit" && mode === "approval-required";
    if (offered >= slots) return { ...label, state: "queued", needsApproval };
    offered += 1;
    return { ...label, state: "candidate", needsApproval };
  });
  return {
    kind: "preview" as const,
    limit,
    slots,
    offered,
    counts,
    rows,
    ...suggestLinks(plan.rows),
  };
}
