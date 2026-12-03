import { describe, expect, it } from "vite-plus/test";

import { applyEvents } from "./remoteTeamsStore";
import { messageFromEvent, type TeamEventDto } from "./teamsApi";
import { createTeam } from "./teamsModel";

const event = (seq: number, type: string, payload: Record<string, unknown>): TeamEventDto => ({
  seq,
  type,
  actor: null,
  payload,
  createdAt: "2026-12-02T10:00:00.000Z",
});

describe("remote team sync", () => {
  it("turns message events into chat messages with resolved authors", () => {
    expect(
      messageFromEvent(
        event(1, "message.created", {
          id: "m1",
          text: "hi",
          author: { kind: "member", username: "alice" },
        }),
      ),
    ).toMatchObject({ id: "m1", text: "hi", author: { kind: "member", username: "alice" } });
    expect(
      messageFromEvent(
        event(2, "message.created", { id: "m2", text: "hello", author: { kind: "sparky" } }),
      )?.author,
    ).toEqual({ kind: "sparky" });
    expect(messageFromEvent(event(3, "state.changed", { scope: "members" }))).toBeNull();
    expect(messageFromEvent(event(4, "message.created", {}))).toBeNull();
  });

  it("appends new messages once (idempotent against snapshot overlap) and flags state changes", () => {
    const team = createTeam({ name: "T", ownerUsername: "alice" });
    const first = applyEvents(team, [
      event(5, "message.created", {
        id: "a",
        text: "one",
        author: { kind: "member", username: "alice" },
      }),
    ]);
    expect(first.team.messages.at(-1)?.text).toBe("one");
    expect(first.needsRefresh).toBe(false);

    const replay = applyEvents(first.team, [
      event(5, "message.created", {
        id: "a",
        text: "one",
        author: { kind: "member", username: "alice" },
      }),
      event(6, "state.changed", { scope: "features" }),
    ]);
    expect(replay.team).toBe(first.team);
    expect(replay.team.messages.filter((m) => m.id === "a")).toHaveLength(1);
    expect(replay.needsRefresh).toBe(true);
  });

  it("caps history so a long-lived session does not grow without bound", () => {
    let team = createTeam({ name: "T", ownerUsername: "alice" });
    const events = Array.from({ length: 600 }, (_, i) =>
      event(i + 10, "message.created", { id: `m${i}`, text: `t${i}`, author: { kind: "sparky" } }),
    );
    team = applyEvents(team, events).team;
    expect(team.messages).toHaveLength(500);
    expect(team.messages.at(-1)?.id).toBe("m599");
  });
});
