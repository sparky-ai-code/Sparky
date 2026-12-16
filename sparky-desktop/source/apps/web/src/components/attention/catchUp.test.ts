import { EnvironmentId, MessageId, ProjectId, ThreadId, TurnId } from "@sparky/contracts";
import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";
import {
  acknowledge,
  allEntries,
  attentionRows,
  CatchUpSchema,
  deviceKey,
  emptyPreferences,
  entrySearch,
  matches,
  remind,
  results,
  review,
  saveFilter,
  signals,
  visibleChats,
  type Preferences,
} from "./catchUp";

const env = EnvironmentId.make("station");
const remote = EnvironmentId.make("remote");
const live = new Map([
  [env, "Local"],
  [remote, "Remote"],
]);
const project = { id: ProjectId.make("p"), title: "Private project", environmentId: env };
const time = "2026-12-10T11:05:00Z";
function turn(id: string) {
  return {
    turnId: TurnId.make(id),
    assistantMessageId: MessageId.make("msg-" + id),
    requestedAt: time,
    startedAt: time,
    completedAt: time,
    state: "completed" as const,
  };
}
const shell = {
  environmentId: env,
  id: ThreadId.make("chat"),
  projectId: project.id,
  title: "Private chat",
  archivedAt: null,
  updatedAt: time,
  session: null,
  latestTurn: turn("C"),
  interactionMode: "plan" as const,
  hasActionableProposedPlan: false,
  hasPendingUserInput: false,
};
const chat = visibleChats([project], [shell], live)[0]!;
const checkpoints = ["A", "B", "C"].map((id, index) => ({
  ...turn(id),
  status: "ready" as const,
  checkpointTurnCount: index + 1,
}));
const messages = checkpoints.map((t) => ({
  id: t.assistantMessageId,
  turnId: t.turnId,
  role: "assistant" as const,
  streaming: false,
  updatedAt: time,
  text: "Private agent reply",
}));
const detail = { ...shell, deletedAt: null, checkpoints, messages };
const entries = results(chat, detail, true)!;
const codec = Schema.fromJsonString(CatchUpSchema);
const encode = Schema.encodeSync(codec);
const decode = Schema.decodeSync(codec);
const restart = (state: Preferences) => decode(encode(state));

describe("Catch up", () => {
  it("refuses hidden, archived, disconnected and cross-environment chats before reading details", () => {
    expect(
      visibleChats(
        [project],
        [
          { ...shell, hidden: true },
          { ...shell, archivedAt: time },
          { ...shell, environmentId: remote },
          { ...shell, projectId: ProjectId.make("inaccessible") },
        ],
        live,
      ),
    ).toEqual([]);
    expect(visibleChats([project], [shell], new Map())).toEqual([]);
    const other = visibleChats(
      [{ ...project, environmentId: remote }],
      [{ ...shell, environmentId: remote }],
      live,
    )[0]!;
    expect(results(other, detail, true)).toBeNull();
    expect(results(chat, { ...detail, updatedAt: "2026-12-10T11:00:00Z" }, true)).toBeNull();
    expect(results(chat, { ...detail, deletedAt: time }, true)).toBeNull();
    expect(results(chat, detail, false)).toBeNull();
  });

  it("keeps only B pending after reviewing C, restarting, reviewing A and replaying B", () => {
    const replay = results(
      chat,
      { ...detail, checkpoints: [...checkpoints, checkpoints[1]!] },
      true,
    )!;
    expect(replay).toHaveLength(3);
    expect(replay.map((entry) => entry.kind === "result" && entry.ordinal)).toEqual([1, 2, 3]);
    const persisted = restart(review(emptyPreferences, entries[2]!, true));
    expect(attentionRows(replay, persisted, 0).filter((row) => row.pending)).toHaveLength(2);
    const after = restart(review(persisted, entries[0]!, true));
    const rows = attentionRows(replay, after, 0);
    expect(rows.filter((row) => row.pending).map((row) => row.entry)).toEqual([entries[1]]);
    expect(rows.filter((row) => row.reviewed)).toHaveLength(2);
    expect(acknowledge(after, rows).reviewed).toEqual(after.reviewed);
    expect(encode(after)).not.toContain("Private");
    expect(deviceKey("a")).not.toBe(deviceKey("b"));
    expect(deviceKey("local")).not.toBe(deviceKey(null));
    const otherChat = visibleChats(
      [{ ...project, environmentId: remote }],
      [{ ...shell, environmentId: remote }],
      live,
    )[0]!;
    const otherRows = results(otherChat, { ...detail, environmentId: remote }, true)!;
    expect(attentionRows(otherRows, after, 0).every((row) => row.pending)).toBe(true);
  });

  it("never promotes an internal, streaming, interrupted or mismatched reply into a result", () => {
    expect(
      results(
        chat,
        {
          ...detail,
          hiddenTurnIds: [TurnId.make("A")],
          messages: [
            messages[0]!,
            messages[1]!,
            { ...messages[1]!, hidden: true, role: "user" },
            { ...messages[2]!, streaming: true },
          ],
        },
        true,
      ),
    ).toEqual([]);
    expect(results(chat, { ...detail, pendingTurnHidden: true }, true)).toBeNull();
    expect(
      results(
        { ...chat, shell: { ...shell, latestTurn: { ...turn("C"), state: "interrupted" } } },
        { ...detail, messages: [messages[2]!] },
        true,
      ),
    ).toEqual([]);
    expect(
      results(chat, { ...detail, messages: [{ ...messages[2]!, turnId: TurnId.make("A") }] }, true),
    ).toEqual([]);
    expect(
      results(
        {
          ...chat,
          shell: { ...shell, session: { status: "running", activeTurnId: TurnId.make("C") } },
        },
        { ...detail, messages: [messages[2]!] },
        true,
      ),
    ).toEqual([]);
  });

  it("anchors the selected reply rather than a newer result and never focuses a question by guess", () => {
    expect(entrySearch(entries[0]!, "jump-1")).toEqual({
      messageId: "msg-A",
      focusRequestId: "jump-1",
    });
    expect(entrySearch(entries[0]!, "jump-2")).toEqual({
      messageId: "msg-A",
      focusRequestId: "jump-2",
    });
    const question = signals({ ...chat, shell: { ...shell, hasPendingUserInput: true } })[0]!;
    expect(entrySearch(question, "jump-3")).toEqual({});
    expect(review(emptyPreferences, question, true)).toBe(emptyPreferences);
    expect(remind(emptyPreferences, question, 500)).toBe(emptyPreferences);
  });

  it("restores a named question filter across sixty chats, tracks resolution and resets without review", () => {
    const projects = ["A", "B", "C"].map((id) => ({ ...project, id: ProjectId.make(id) }));
    const collect = (resolve: boolean) => {
      const threads = Array.from({ length: 60 }, (_, i) => ({
        ...shell,
        id: ThreadId.make("chat-" + i),
        projectId: projects[i % 3]!.id,
        hasPendingUserInput: i < 6 && !(resolve && i === 0),
        hasActionableProposedPlan: true,
      }));
      return visibleChats(projects, threads, live).flatMap(signals);
    };
    const before = collect(false);
    const after = collect(true);
    const stored = restart(
      saveFilter(emptyPreferences, "Team A", {
        project: before[0]!.chat.projectKey,
        reason: "question",
        changed: false,
      }),
    );
    const saved = stored.filters[0]!;
    expect(saved.name).toBe("Team A");
    expect(
      attentionRows(before, stored, 0).filter((row) => matches(row, saved.filter)),
    ).toHaveLength(2);
    expect(
      attentionRows(after, stored, 0).filter((row) => matches(row, saved.filter)),
    ).toHaveLength(1);
    expect(attentionRows(after, stored, 0).filter((row) => matches(row, allEntries))).toHaveLength(
      60,
    );
    expect(stored.reviewed).toEqual([]);
  });

  it("acknowledges only the displayed changes and keeps an older reconnect visible", () => {
    const question = signals({ ...chat, shell: { ...shell, hasPendingUserInput: true } })[0]!;
    const failure = signals({
      ...chat,
      shell: { ...shell, latestTurn: { ...turn("X"), state: "error" } },
    })[0]!;
    expect(failure.kind).toBe("failure");
    const seen = restart(
      acknowledge(emptyPreferences, attentionRows([question], emptyPreferences, 0)),
    );
    const filter = { ...allEntries, changed: true };
    const repeat = () =>
      attentionRows([question, failure, ...entries], seen, 0).filter((row) => matches(row, filter));
    expect(repeat().map((row) => row.entry)).toContain(failure);
    expect(repeat()).toHaveLength(4);
    expect(repeat().filter((row) => row.pending)).toHaveLength(3);
    expect(seen.reviewed).toEqual([]);
  });

  it("resurfaces one reviewed reminder after restart without delaying a new question or rerunning work", () => {
    const result = entries[1]!;
    const question = signals({ ...chat, shell: { ...shell, hasPendingUserInput: true } })[0]!;
    const old = review(emptyPreferences, result, true);
    const checked = acknowledge(old, attentionRows([result], old, 0));
    const state = restart(remind(remind(checked, result, 100), result, 200));
    expect(state.reminders).toHaveLength(1);
    const now = attentionRows([result, question], state, 150);
    expect(now.filter((row) => matches(row, allEntries)).map((row) => row.entry)).toEqual([
      question,
    ]);
    expect(now.filter((row) => matches(row, { ...allEntries, reason: "later" }))).toHaveLength(1);
    const due = attentionRows([result, question], state, 200);
    expect(due.filter((row) => row.due)).toHaveLength(1);
    expect(due[0]).toMatchObject({ reviewed: true, changed: true, pending: false, entry: result });
    const cancelled = restart(remind(state, result, null));
    expect(attentionRows([result], cancelled, 300)[0]).toMatchObject({
      due: false,
      later: false,
      reviewed: true,
      changed: false,
    });
  });

  it("shows changes in two of ten projects, then includes the unavailable one only on reconnect", () => {
    const ten = Array.from({ length: 10 }, (_, i) => ({
      id: ProjectId.make("p-" + i),
      title: "P" + i,
      environmentId: i === 9 ? remote : env,
    }));
    const shells = ten.map((p, i) => ({
      ...shell,
      projectId: p.id,
      environmentId: p.environmentId,
      id: ThreadId.make("thread-" + i),
      hasPendingUserInput: true,
    }));
    const entriesFor = (online: boolean) =>
      visibleChats(ten, shells, online ? live : new Map([[env, "Local"]])).flatMap(signals);
    const baseline = acknowledge(
      emptyPreferences,
      attentionRows(entriesFor(false).slice(0, 7), emptyPreferences, 0),
    );
    const recent = (online: boolean) =>
      attentionRows(entriesFor(online), restart(baseline), 0)
        .filter((row) => matches(row, { ...allEntries, changed: true }))
        .map((row) => row.entry.chat.project)
        .sort();
    expect(recent(false)).toEqual(["P7", "P8"]);
    expect(recent(false)).toEqual(["P7", "P8"]);
    expect(recent(true)).toEqual(["P7", "P8", "P9"]);
  });

  it("does not replay an acknowledged due entry after its reminder is dismissed", () => {
    const result = entries[0]!;
    const scheduled = remind(emptyPreferences, result, 10);
    const seen = acknowledge(scheduled, attentionRows([result], scheduled, 10));
    const cleared = restart(remind(seen, result, null));
    expect(attentionRows([result], cleared, 11)[0]).toMatchObject({
      changed: false,
      pending: true,
    });
  });

  it("recovers a selected result after a new question replaces the latest turn without a checkpoint", () => {
    const stored = restart(remind(review(emptyPreferences, entries[2]!, true), entries[2]!, 100));
    const next = { ...chat, shell: { ...shell, latestTurn: turn("D"), hasPendingUserInput: true } };
    const updated = { ...detail, checkpoints: [], latestTurn: turn("D") };
    const restored = results(next, updated, true, stored.reminders)!;
    expect(restored).toHaveLength(1);
    expect(entrySearch(restored[0]!, "jump")).toEqual({
      messageId: "msg-C",
      focusRequestId: "jump",
    });
    const rows = attentionRows([...signals(next), ...restored], stored, 101);
    expect(rows[0]).toMatchObject({ due: true, reviewed: true });
    expect(rows[1]?.entry.kind).toBe("question");
    expect(results(next, { ...updated, messages: [] }, true, stored.reminders)).toEqual([]);
    expect(
      results(next, { ...updated, hiddenTurnIds: [TurnId.make("C")] }, true, stored.reminders),
    ).toEqual([]);
    const wrongTurn = stored.reminders.map((r) => ({ ...r, messageId: MessageId.make("msg-B") }));
    expect(results(next, updated, true, wrongTurn)).toEqual([]);
  });
});
