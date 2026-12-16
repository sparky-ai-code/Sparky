import type { VcsInspectWorktreeResult } from "@sparky/contracts";
import { stackedThreadToast, toastManager } from "./components/ui/toast";

type Revision = Pick<VcsInspectWorktreeResult, "refName" | "head">;

interface WorktreeOffer {
  readonly path: string;
  readonly inUse: () => boolean;
  readonly inspect: () => Promise<VcsInspectWorktreeResult>;
  readonly confirm: (message: string) => Promise<boolean>;
  readonly remove: (revision: Revision) => Promise<void>;
  readonly restore: (revision: Revision) => Promise<void>;
}

export function describeCleanup(status: VcsInspectWorktreeResult) {
  const remote =
    status.upstream && status.ahead !== null
      ? `${status.ahead} ahead of ${status.upstream} (last known)`
      : "Unpushed count unknown";
  return [
    `${status.refName} · ${status.head.slice(0, 10)}`,
    `${status.staged} staged, ${status.unstaged} unstaged, ${status.untracked} untracked, ${status.ignored} ignored entries`,
    ...(status.conflicts ? [`${status.conflicts} conflicts`] : []),
    remote,
  ].join(". ");
}

// Two explicit actions are required: choosing cleanup and confirming the
// reviewed path. The toast expiring or being dismissed is a no-op.
export async function offerWorktreeCleanup(offer: WorktreeOffer): Promise<void> {
  const kept = (description: string) =>
    toastManager.add(
      stackedThreadToast({
        type: "info",
        title: "Worktree kept",
        description,
        timeout: 15_000,
      }),
    );
  if (offer.inUse()) return;
  let status: VcsInspectWorktreeResult;
  try {
    status = await offer.inspect();
  } catch {
    kept(`Could not verify the checkout at ${offer.path}. No files were removed.`);
    return;
  }
  if (offer.inUse()) return;
  const summary = describeCleanup(status);
  if (
    status.blocked ||
    status.staged ||
    status.unstaged ||
    status.untracked ||
    status.ignored ||
    status.conflicts
  ) {
    kept(`${offer.path}. ${summary}. ${status.blocked ?? "Local work remains in the folder."}`);
    return;
  }
  const revision = { refName: status.refName, head: status.head };
  let claimed = false;
  const offerId = toastManager.add(
    stackedThreadToast({
      type: "info",
      title: "Thread deleted. Worktree kept.",
      description: `${offer.path}. ${summary}. The local branch will stay available.`,
      timeout: 20_000,
      actionVariant: "destructive",
      actionProps: {
        children: "Remove clean folder…",
        onClick: async () => {
          if (claimed) return;
          claimed = true;
          toastManager.close(offerId);
          try {
            if (
              !(await offer.confirm(
                [
                  "Remove this clean worktree?",
                  offer.path,
                  summary,
                  "The local branch and a recovery reference will remain. Undo restores files, not the deleted conversation.",
                ].join("\n"),
              ))
            )
              return;
            if (offer.inUse()) {
              kept("A thread or draft now uses this folder.");
              return;
            }
            await offer.remove(revision);
          } catch (error) {
            toastManager.add(
              stackedThreadToast({
                type: "warning",
                title: "Could not confirm worktree removal",
                description:
                  error instanceof Error ? error.message : `Check ${offer.path} before retrying.`,
              }),
            );
            return;
          }
          const undoId = toastManager.add(
            stackedThreadToast({
              type: "success",
              title: "Clean worktree removed",
              description: `Saved ${revision.refName} at ${revision.head.slice(0, 10)} locally.`,
              timeout: 30_000,
              actionProps: {
                children: "Undo",
                onClick: async () => {
                  toastManager.close(undoId);
                  try {
                    await offer.restore(revision);
                    toastManager.add(
                      stackedThreadToast({
                        type: "success",
                        title: "Worktree restored",
                        description: offer.path,
                      }),
                    );
                  } catch {
                    toastManager.add(
                      stackedThreadToast({
                        type: "warning",
                        title: "Could not restore the original folder",
                        description: `Check the path and branch. Saved locally as refs/sparky/recovered-worktrees/${revision.head}.`,
                        timeout: 0,
                      }),
                    );
                  }
                },
              },
            }),
          );
        },
      },
    }),
  );
}
