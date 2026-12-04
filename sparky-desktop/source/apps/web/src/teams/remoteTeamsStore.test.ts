import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { applyEvents, startRemoteSync, useRemoteTeamsStore } from "./remoteTeamsStore";
import { TeamsApiError, messageFromEvent, type TeamEventDto } from "./teamsApi";
import { createTeam } from "./teamsModel";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  snapshot: vi.fn(),
  events: vi.fn(),
  invitesChanged: vi.fn(),
}));

vi.mock("./teamsApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./teamsApi")>();
  return { ...actual, teamsApi: api };
});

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

describe("invite delivery", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    useRemoteTeamsStore.setState({ teams: [], invites: [], serverUsername: null, syncError: null });
  });

  it("re-reads invites as soon as the invitee's version moves, without waiting for the list timer", async () => {
    let sent = false;
    let version = 0;
    api.list.mockImplementation(async () => ({
      username: "carol",
      teams: [],
      invites:
        version > 0
          ? [
              {
                id: "inv_1",
                teamId: "team_1",
                teamName: "Core",
                fromUsername: "alice",
                createdAt: 1,
              },
            ]
          : [],
      inboxVersion: version,
    }));
    api.invitesChanged.mockImplementation(
      (after: number, signal: AbortSignal) =>
        new Promise<{ version: number }>((resolve) => {
          const check = setInterval(() => {
            if (sent) {
              clearInterval(check);
              resolve({ version: after + 1 });
            }
          }, 5);
          signal.addEventListener("abort", () => {
            clearInterval(check);
            resolve({ version: after });
          });
        }),
    );

    const stop = startRemoteSync();
    try {
      await vi.waitFor(() =>
        expect(api.invitesChanged).toHaveBeenCalledWith(0, expect.any(AbortSignal)),
      );
      expect(useRemoteTeamsStore.getState().invites).toEqual([]);

      sent = true;
      version = 1;
      await vi.waitFor(() => expect(useRemoteTeamsStore.getState().invites).toHaveLength(1), {
        timeout: 1_000,
      });
      expect(useRemoteTeamsStore.getState().invites[0]).toMatchObject({
        fromUsername: "alice",
        toUsername: "carol",
        status: "pending",
      });
    } finally {
      stop();
    }
  });

  it("does not poll for invites while the list is failing", async () => {
    api.list.mockRejectedValue(new TeamsApiError(403, "username_required", "Choose a username."));
    const stop = startRemoteSync();
    try {
      await vi.waitFor(() =>
        expect(useRemoteTeamsStore.getState().syncError?.code).toBe("username_required"),
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(api.invitesChanged).not.toHaveBeenCalled();
    } finally {
      stop();
    }
  });

  it("aborts the invite poll when sync stops", async () => {
    api.list.mockResolvedValue({ username: "carol", teams: [], invites: [], inboxVersion: 0 });
    api.invitesChanged.mockImplementation(
      (after: number, signal: AbortSignal) =>
        new Promise<{ version: number }>((resolve) => {
          signal.addEventListener("abort", () => resolve({ version: after }));
        }),
    );
    const stop = startRemoteSync();
    await vi.waitFor(() => expect(api.invitesChanged).toHaveBeenCalledTimes(1));
    const signal = api.invitesChanged.mock.calls[0]?.[1] as AbortSignal;
    stop();
    expect(signal.aborted).toBe(true);
  });
});
