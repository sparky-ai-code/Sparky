import { describe, expect, it } from "vite-plus/test";

import type { CommanderActivityEntry } from "@sparky/contracts";

import { buildActivityRows } from "./commanderActivityView.ts";

const base = { silentRetries: 0, escalated: false };

describe("buildActivityRows", () => {
  it("collapses inbox status changes into one row with the latest status", () => {
    const entries: CommanderActivityEntry[] = [
      { ...base, id: "1", recordedAt: "2026-12-05T10:00:00.000Z", kind: "action", request: "summary", inboxMessageId: "m1", inboxStatus: "queued" },
      { ...base, id: "2", recordedAt: "2026-12-05T10:00:01.000Z", kind: "action", request: "summary", inboxMessageId: "m1", inboxStatus: "handling" },
      { ...base, id: "3", recordedAt: "2026-12-05T10:00:02.000Z", kind: "action", request: "summary", inboxMessageId: "m1", inboxStatus: "done" },
    ];
    const rows = buildActivityRows(entries);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "inbox", inboxStatus: "done", title: "summary" });
  });

  it("shows trigger outcomes with match, retries, escalation, and finish time", () => {
    const rows = buildActivityRows([
      {
        ...base,
        id: "t1",
        recordedAt: "2026-12-05T10:00:00.000Z",
        kind: "background-thread",
        request: "Weekly summary",
        finishedAt: "2026-12-05T09:59:50.000Z",
        matched: false,
        silentRetries: 3,
        escalated: true,
        note: "retries exhausted",
      },
    ]);
    expect(rows[0]).toMatchObject({
      kind: "trigger",
      when: "2026-12-05T09:59:50.000Z",
      matched: false,
      silentRetries: 3,
      escalated: true,
      note: "retries exhausted",
    });
  });

  it("sorts newest first", () => {
    const rows = buildActivityRows([
      { ...base, id: "old", recordedAt: "2026-12-05T08:00:00.000Z", kind: "action", request: "old" },
      { ...base, id: "new", recordedAt: "2026-12-05T11:00:00.000Z", kind: "action", request: "new" },
    ]);
    expect(rows.map((r) => r.id)).toEqual(["new", "old"]);
  });
});
