import { describe, expect, it } from "vite-plus/test";

import { deriveHasActionableProposedPlan } from "./proposedPlanStatus.ts";

type Input = Parameters<typeof deriveHasActionableProposedPlan>[0];
type Plan = Input["proposedPlans"][number];

function legacyStatus({ latestTurnId, proposedPlans }: Input): boolean {
  const sorted = [...proposedPlans].toSorted(
    (left, right) =>
      left.updatedAt.localeCompare(right.updatedAt) || left.planId.localeCompare(right.planId),
  );
  const latestForTurn =
    latestTurnId === null ? undefined : sorted.findLast((plan) => plan.turnId === latestTurnId);
  const plan = latestForTurn ?? sorted.at(-1);
  return plan !== undefined && plan.implementedAt === null;
}

const row = (planId: string, turnId: string | null, updatedAt: string, done: boolean): Plan => ({
  planId,
  turnId,
  updatedAt,
  implementedAt: done ? "2026-12-15T10:40:30Z" : null,
});

describe("deriveHasActionableProposedPlan", () => {
  it("prefers the current turn, otherwise selects the newest plan across any turn", () => {
    const proposedPlans = [
      row("z", "old", "2026-12-15T10:00:00Z", false),
      row("a", null, "2026-12-15T10:30:00Z", false),
      row("b", "current", "2026-12-15T10:10:00Z", true),
    ];
    expect(deriveHasActionableProposedPlan({ latestTurnId: "current", proposedPlans })).toBe(false);
    expect(deriveHasActionableProposedPlan({ latestTurnId: "missing", proposedPlans })).toBe(true);
    expect(deriveHasActionableProposedPlan({ latestTurnId: null, proposedPlans })).toBe(true);
    expect(deriveHasActionableProposedPlan({ latestTurnId: "current", proposedPlans: [] })).toBe(
      false,
    );
  });

  it("keeps ID ordering and stable last-row ties without changing the input", () => {
    const proposedPlans = Object.freeze([
      Object.freeze(row("z", "current", "2026-12-15T10:00:00Z", false)),
      Object.freeze(row("a", "current", "2026-12-15T10:00:00Z", false)),
      Object.freeze(row("z", "current", "2026-12-15T10:00:00Z", true)),
    ]);
    expect(deriveHasActionableProposedPlan({ latestTurnId: "current", proposedPlans })).toBe(false);
    expect(deriveHasActionableProposedPlan({ latestTurnId: null, proposedPlans })).toBe(false);
    expect(
      deriveHasActionableProposedPlan({
        latestTurnId: null,
        proposedPlans: proposedPlans.toReversed(),
      }),
    ).toBe(true);
  });

  it("matches the previous sort on varied unsorted timestamps, turn IDs, and collation ties", () => {
    let state = 0x193716;
    const next = (size: number) => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return (state >>> 8) % size;
    };
    const ids = ["a", "A", "é", "e\u0301", "z", "2", "10", "東京"];
    const turns = ["current", "other", null] as const;
    for (let iteration = 0; iteration < 400; iteration++) {
      const proposedPlans = Array.from({ length: next(50) }, () =>
        row(ids[next(ids.length)]!, turns[next(turns.length)]!, String(next(19)), next(2) === 0),
      );
      for (const latestTurnId of [...turns, "missing"]) {
        const input = { latestTurnId, proposedPlans };
        expect(deriveHasActionableProposedPlan(input)).toBe(legacyStatus(input));
      }
    }
  });
});
