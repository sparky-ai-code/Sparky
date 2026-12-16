import type { VcsRef } from "@sparky/contracts";

export function routeBranchPick(
  ref: VcsRef,
  mode: { readonly compare: boolean; readonly running: boolean },
  actions: {
    readonly inspect: (ref: VcsRef) => void;
    readonly select: (ref: VcsRef) => void;
  },
) {
  if (mode.compare || mode.running) return actions.inspect(ref);
  actions.select(ref);
}

// Re-read live state after a native confirmation, which can sit open while
// another turn starts or the user navigates to a different conversation.
export async function confirmComparedBranchSwitch(input: {
  readonly confirm: () => Promise<boolean>;
  readonly canSwitch: () => boolean;
  readonly select: () => void;
}) {
  if (!input.canSwitch() || !(await input.confirm()) || !input.canSwitch()) return false;
  input.select();
  return true;
}
