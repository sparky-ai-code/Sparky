import type { UiCustomization, UiDesign } from "@sparky/contracts";

export type DesignJsStatus = "none" | "approved" | "needs-approval";

/** Splits the library into active and archived designs, most recently changed first. */
export function partitionDesigns(designs: ReadonlyArray<UiDesign>): {
  readonly active: ReadonlyArray<UiDesign>;
  readonly archived: ReadonlyArray<UiDesign>;
} {
  const byRecent = (a: UiDesign, b: UiDesign) => b.updatedAt - a.updatedAt;
  return {
    active: designs.filter((design) => !design.archived).sort(byRecent),
    archived: designs.filter((design) => design.archived).sort(byRecent),
  };
}

/**
 * The library design that is applied right now, if any. The stored active id can go stale
 * (for example after an undo or a tool restore), so it counts only if its content matches.
 */
export function designOfLiveContent(
  ui: Pick<UiCustomization, "css" | "js" | "designs" | "activeDesignId">,
): UiDesign | undefined {
  const design = ui.designs.find((candidate) => candidate.id === ui.activeDesignId);
  return design && design.css === ui.css && design.js === ui.js ? design : undefined;
}

export function designJsStatus(design: UiDesign): DesignJsStatus {
  if (design.js.trim() === "") return "none";
  return design.jsApproved ? "approved" : "needs-approval";
}
