import { describe, expect, it } from "vite-plus/test";

import {
  COMMANDER_HIDDEN_THREAD_REJECTION,
  decideHiddenThreadCreate,
  latestUserRequestText,
} from "./hiddenThreadPolicy.ts";

describe("Commander hidden thread guard", () => {
  it("allows a Commander to create a hidden thread when the user asked for hidden threads", () => {
    expect(
      decideHiddenThreadCreate({
        hidden: true,
        creatorIsCommander: true,
        latestUserRequest: "Start two hidden agents to sweep the backlog",
      }),
    ).toEqual({ kind: "allow" });
  });

  it("rejects a Commander's hidden request when the user did not ask for hidden threads", () => {
    expect(
      decideHiddenThreadCreate({
        hidden: true,
        creatorIsCommander: true,
        latestUserRequest: "Start two agents to sweep the backlog",
      }),
    ).toEqual({ kind: "reject", message: COMMANDER_HIDDEN_THREAD_REJECTION });
    expect(
      decideHiddenThreadCreate({ hidden: true, creatorIsCommander: true, latestUserRequest: null }),
    ).toMatchObject({ kind: "reject" });
  });

  it("keeps Commander-started agents visible by default", () => {
    expect(
      decideHiddenThreadCreate({
        hidden: undefined,
        creatorIsCommander: true,
        latestUserRequest: "Start two agents to sweep the backlog",
      }),
    ).toEqual({ kind: "allow" });
    expect(
      decideHiddenThreadCreate({ hidden: false, creatorIsCommander: true, latestUserRequest: null }),
    ).toEqual({ kind: "allow" });
  });

  it("does not restrict hidden threads for agents that are not a Commander", () => {
    expect(
      decideHiddenThreadCreate({ hidden: true, creatorIsCommander: false, latestUserRequest: null }),
    ).toEqual({ kind: "allow" });
  });

  it("reads the user's latest chat request, not inbox turns or agent replies", () => {
    expect(
      latestUserRequestText([
        { role: "user", text: "Use hidden agents", hidden: false, createdAt: "2026-12-10T10:00:00.000Z" },
        { role: "assistant", text: "Done", createdAt: "2026-12-10T10:01:00.000Z" },
        { role: "user", text: "Now start a visible reviewer", createdAt: "2026-12-10T10:02:00.000Z" },
        { role: "user", text: "Inbox: hidden report", hidden: true, createdAt: "2026-12-10T10:03:00.000Z" },
      ]),
    ).toBe("Now start a visible reviewer");
    expect(latestUserRequestText([])).toBeNull();
  });
});
