import { describe, expect, it } from "vite-plus/test";

import {
  COMMANDER_VISIBLE_THREAD_REJECTION,
  decideHiddenThreadCreate,
  latestUserRequestText,
} from "./hiddenThreadPolicy.ts";

describe("Commander hidden thread guard", () => {
  it("creates a Commander's thread hidden by default, with no request needed", () => {
    expect(
      decideHiddenThreadCreate({
        hidden: undefined,
        creatorIsCommander: true,
        latestUserRequest: "Start two agents to sweep the backlog",
      }),
    ).toEqual({ kind: "allow", hidden: true });
    expect(
      decideHiddenThreadCreate({ hidden: undefined, creatorIsCommander: true, latestUserRequest: null }),
    ).toEqual({ kind: "allow", hidden: true });
  });

  it("allows an explicit hidden thread from a Commander without asking for the word hidden", () => {
    expect(
      decideHiddenThreadCreate({
        hidden: true,
        creatorIsCommander: true,
        latestUserRequest: "Start two agents to sweep the backlog",
      }),
    ).toEqual({ kind: "allow", hidden: true });
    expect(
      decideHiddenThreadCreate({ hidden: true, creatorIsCommander: true, latestUserRequest: null }),
    ).toEqual({ kind: "allow", hidden: true });
  });

  it("allows a visible thread from a Commander only when the user asked for visible", () => {
    expect(
      decideHiddenThreadCreate({
        hidden: false,
        creatorIsCommander: true,
        latestUserRequest: "Start a visible reviewer",
      }),
    ).toEqual({ kind: "allow", hidden: false });
    expect(
      decideHiddenThreadCreate({
        hidden: false,
        creatorIsCommander: true,
        latestUserRequest: "Please make the reviewer VISIBLE in the sidebar",
      }),
    ).toEqual({ kind: "allow", hidden: false });
  });

  it("rejects a visible thread from a Commander when the user did not ask for visible", () => {
    expect(
      decideHiddenThreadCreate({
        hidden: false,
        creatorIsCommander: true,
        latestUserRequest: "Start two agents to sweep the backlog",
      }),
    ).toEqual({ kind: "reject", message: COMMANDER_VISIBLE_THREAD_REJECTION });
    expect(
      decideHiddenThreadCreate({ hidden: false, creatorIsCommander: true, latestUserRequest: null }),
    ).toMatchObject({ kind: "reject" });
  });

  it("does not treat the word hidden as a request for a visible thread", () => {
    expect(
      decideHiddenThreadCreate({
        hidden: false,
        creatorIsCommander: true,
        latestUserRequest: "Use hidden agents for this",
      }),
    ).toMatchObject({ kind: "reject" });
  });

  it("does not restrict threads for agents that are not a Commander", () => {
    expect(
      decideHiddenThreadCreate({ hidden: true, creatorIsCommander: false, latestUserRequest: null }),
    ).toEqual({ kind: "allow", hidden: true });
    expect(
      decideHiddenThreadCreate({ hidden: false, creatorIsCommander: false, latestUserRequest: null }),
    ).toEqual({ kind: "allow", hidden: false });
    expect(
      decideHiddenThreadCreate({ hidden: undefined, creatorIsCommander: false, latestUserRequest: null }),
    ).toEqual({ kind: "allow", hidden: undefined });
  });

  it("reads the user's latest chat request, not inbox turns or agent replies", () => {
    expect(
      latestUserRequestText([
        { role: "user", text: "Use hidden agents", hidden: false, createdAt: "2026-12-10T10:00:00.000Z" },
        { role: "assistant", text: "Done", createdAt: "2026-12-10T10:01:00.000Z" },
        { role: "user", text: "Now start a visible reviewer", createdAt: "2026-12-10T10:02:00.000Z" },
        { role: "user", text: "Inbox: visible report", hidden: true, createdAt: "2026-12-10T10:03:00.000Z" },
      ]),
    ).toBe("Now start a visible reviewer");
    expect(latestUserRequestText([])).toBeNull();
  });
});
