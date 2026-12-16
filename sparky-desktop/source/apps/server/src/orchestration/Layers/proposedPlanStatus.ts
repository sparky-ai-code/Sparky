interface ProposedPlanStatus {
  readonly planId: string;
  readonly turnId: string | null;
  readonly updatedAt: string;
  readonly implementedAt: string | null;
}

const comparePlanOrder = (left: ProposedPlanStatus, right: ProposedPlanStatus) =>
  left.updatedAt.localeCompare(right.updatedAt) || left.planId.localeCompare(right.planId);

export function deriveHasActionableProposedPlan(input: {
  readonly latestTurnId: string | null;
  readonly proposedPlans: ReadonlyArray<ProposedPlanStatus>;
}): boolean {
  let selected: ProposedPlanStatus | null = null;
  let hasCurrentTurnPlan = false;

  for (const plan of input.proposedPlans) {
    const isCurrentTurn = input.latestTurnId !== null && plan.turnId === input.latestTurnId;
    if (hasCurrentTurnPlan && !isCurrentTurn) continue;

    // A current-turn plan outranks every fallback. Among equal ranks, an
    // exact comparison tie selects the last input row, as the stable sort did.
    if (
      (isCurrentTurn && !hasCurrentTurnPlan) ||
      selected === null ||
      comparePlanOrder(selected, plan) <= 0
    ) {
      selected = plan;
      hasCurrentTurnPlan = isCurrentTurn;
    }
  }

  return selected !== null && selected.implementedAt === null;
}
