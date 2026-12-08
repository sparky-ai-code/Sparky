import { describe, expect, it } from "vite-plus/test";
import {
  AUTONOMOUS_ACTION_KINDS,
  USER_GATED_ACTION_KINDS,
  decideCommanderAction,
} from "./autonomy.ts";

describe("Commander autonomy rules", () => {
  it.each(AUTONOMOUS_ACTION_KINDS)("runs %s on its own", (kind) => {
    expect(decideCommanderAction({ kind })).toEqual({ kind: "autonomous" });
  });

  it.each(USER_GATED_ACTION_KINDS)("asks the user before %s", (kind) => {
    const decision = decideCommanderAction({ kind });
    expect(decision.kind).toBe("ask-user");
    if (decision.kind === "ask-user") {
      expect(decision.reason).toBe(kind);
      expect(decision.message.length).toBeGreaterThan(0);
    }
  });

  it("promotes a thread the Commander created without asking", () => {
    expect(
      decideCommanderAction({ kind: "thread.promote", threadCreatedByCommander: true }),
    ).toEqual({
      kind: "autonomous",
    });
  });

  it("asks before promoting a thread the user started", () => {
    expect(
      decideCommanderAction({ kind: "thread.promote", threadCreatedByCommander: false }),
    ).toMatchObject({
      kind: "ask-user",
      reason: "promote-user-thread",
    });
  });

  it("fails closed when the creator of a thread is unknown", () => {
    expect(decideCommanderAction({ kind: "thread.promote" })).toMatchObject({
      kind: "ask-user",
      reason: "promote-user-thread",
    });
  });

  it("fails closed for an action kind it does not know", () => {
    const decision = decideCommanderAction({ kind: "something.new" as never });
    expect(decision.kind).toBe("ask-user");
  });
});
