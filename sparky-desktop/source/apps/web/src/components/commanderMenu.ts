import type { useCommanderActions } from "../hooks/useCommanderActions";
import { requestCommanderDelete } from "./commanderDeleteRequest";
import { stackedThreadToast, toastManager } from "./ui/toast";

type CommanderActions = ReturnType<typeof useCommanderActions>;

/** Thread-menu entries for Commander actions. Promote for regular threads; un-command and delete for Commanders. */
export function commanderMenuItems(isCommander: boolean) {
  return isCommander
    ? [
        { id: "commander-uncommand", label: "Un-command" },
        { id: "commander-delete", label: "Delete Commander", destructive: true },
      ]
    : [{ id: "commander-promote", label: "Make Commander" }];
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
  if (clicked !== "commander-promote" && clicked !== "commander-uncommand") return false;

  const result =
    clicked === "commander-promote"
      ? await commanders.promote({ threadId, actor: "user" }).catch(() => null)
      : await commanders.uncommand(threadId).catch(() => null);
  if (!result || result._tag === "Failure") {
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: clicked === "commander-promote" ? "Could not make a Commander" : "Could not un-command",
        description: "Nothing changed. Try again.",
      }),
    );
    return true;
  }
  commanders.refresh();
  return true;
}
