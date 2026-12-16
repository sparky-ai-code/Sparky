import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { UNSCOPED_CHAT_PROJECT_ID, type ScopedThreadRef } from "@sparky/contracts";
import { Atom } from "effect/unstable/reactivity";
import { useContext, useMemo } from "react";
import { create } from "zustand";
import { environmentShell } from "../../state/shell";
import { environmentThreadDetails, environmentThreadShells } from "../../state/threads";
import { environmentProjects } from "../../state/projects";
import type { PendingApprovalRecord } from "../../session-logic";
import { canAnswerApproval, currentApprovals, type ApprovalTarget } from "./inbox";

// Ephemeral navigation, not a permission. Keep IDs out of URLs, storage, and logs.
export const useApprovalFocus = create<{ target: ApprovalTarget | null }>(() => ({ target: null }));

export function liveApprovalsAtom(ref: ScopedThreadRef) {
  return Atom.make((get) => {
    if (get(environmentShell.stateValueAtom(ref.environmentId)).status !== "live") return null;
    const shell = get(environmentThreadShells.threadShellAtom(ref));
    if (!shell || shell.hidden || shell.archivedAt !== null) return null;
    // A standalone chat has no project row. It can still answer its own requests
    // in the original composer, but is not a project member in the inbox.
    if (shell.projectId !== UNSCOPED_CHAT_PROJECT_ID) {
      const project = get(environmentProjects.projectAtom(shell));
      if (!project || project.environmentId !== ref.environmentId || project.id !== shell.projectId)
        return null;
    }
    const status = get(environmentThreadDetails.statusAtom(ref));
    return currentApprovals(
      shell,
      get(environmentThreadDetails.detailAtom(ref)),
      status === "live",
    );
  });
}

const EMPTY = Atom.make(null);

export function useApprovalGuard(ref: ScopedThreadRef, needsReview: boolean) {
  const registry = useContext(RegistryContext);
  const source = useMemo(() => (needsReview ? liveApprovalsAtom(ref) : EMPTY), [needsReview, ref]);
  const current = useAtomValue(source);
  return {
    current,
    // A reconnect or checkout switch can invalidate an already rendered control.
    stillCurrent: (selected: PendingApprovalRecord) =>
      registry.get(source) === current && canAnswerApproval(current, selected),
  };
}
