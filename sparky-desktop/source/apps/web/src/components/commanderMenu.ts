import type { useCommanderActions } from "../hooks/useCommanderActions";
import { requestCommanderDelete } from "./commanderDeleteRequest";
import { requestCommanderIcon } from "./commanderIconRequest";
import {
  clearCommanderRecommendStatus,
  isCommanderRecommendRunning,
  markCommanderRecommendDone,
  markCommanderRecommendRunning,
} from "./commanderRecommendStatus";
import { stackedThreadToast, toastManager } from "./ui/toast";

type CommanderActions = ReturnType<typeof useCommanderActions>;

/** Thread-menu entries for Commander actions. Promote for regular threads; re-command, un-command and delete for Commanders. */
export function commanderMenuItems(isCommander: boolean) {
  return isCommander
    ? [
        { id: "commander-icon", label: "Change icon" },
        { id: "commander-recommand", label: "Re-command", icon: "refresh-cw" },
        { id: "commander-uncommand", label: "Un-command" },
        { id: "commander-delete", label: "Delete Commander", destructive: true },
      ]
    : [{ id: "commander-promote", label: "Make Commander" }];
}

/** Regenerates a Commander on the server. Silent on success apart from the transient "done" label; failures are logged only. */
async function runCommanderRecommend(threadId: string, commanders: CommanderActions) {
  if (isCommanderRecommendRunning(threadId)) return;
  markCommanderRecommendRunning(threadId);
  const result = await commanders.recommand(threadId).catch((error: unknown) => {
    console.error("Re-command failed.", { threadId, error });
    return null;
  });
  if (!result) {
    clearCommanderRecommendStatus(threadId);
    return;
  }
  if (result._tag === "Failure") {
    console.error("Re-command failed.", { threadId, result });
    clearCommanderRecommendStatus(threadId);
    return;
  }
  markCommanderRecommendDone(threadId);
  commanders.refresh();
}

/** Runs a Commander menu choice. Returns true when the choice was a Commander action. */
export async function handleCommanderMenuChoice(input: {
  readonly clicked: string | null;
  readonly threadId: string;
  readonly commanders: CommanderActions;
}): Promise<boolean> {
  const { clicked, threadId, commanders } = input;
  if (clicked === "commander-delete") {
    requestCommanderDelete(threadId);
    return true;
  }
  if (clicked === "commander-recommand") {
    await runCommanderRecommend(threadId, commanders);
    return true;
  }
  if (clicked === "commander-promote" || clicked === "commander-icon") {
    requestCommanderIcon({ threadId, mode: clicked === "commander-promote" ? "promote" : "change" });
    return true;
  }
  if (clicked !== "commander-uncommand") return false;

  const result = await commanders.uncommand(threadId).catch(() => null);
  if (!result || result._tag === "Failure") {
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: "Could not un-command",
        description: "Nothing changed. Try again.",
      }),
    );
    return true;
  }
  commanders.refresh();
  return true;
}
