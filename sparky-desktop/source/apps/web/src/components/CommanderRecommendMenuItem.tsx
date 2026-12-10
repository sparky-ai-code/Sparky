import type { useCommanderActions } from "../hooks/useCommanderActions";
import { RefreshCwIcon } from "./Hugeicons";
import { handleCommanderMenuChoice } from "./commanderMenu";
import { useCommanderRecommendStatus } from "./commanderRecommendStatus";
import { MenuItem } from "./ui/menu";

type CommanderActions = ReturnType<typeof useCommanderActions>;

/**
 * Re-command item for the thread three-dot menu. The menu stays open while the
 * regeneration runs so the transient "done" label can be shown. Both labels share
 * one grid cell, so swapping them does not change the item's width.
 */
export function CommanderRecommendMenuItem({
  threadId,
  commanders,
}: {
  readonly threadId: string;
  readonly commanders: CommanderActions;
}) {
  const status = useCommanderRecommendStatus(threadId);
  return (
    <MenuItem
      closeOnClick={false}
      data-testid={`thread-recommand-${threadId}`}
      onClick={(event) => {
        // Keep the click from reaching the thread row, which would navigate and may close the sidebar.
        event.stopPropagation();
        void handleCommanderMenuChoice({ clicked: "commander-recommand", threadId, commanders });
      }}
    >
      <RefreshCwIcon className="size-3.5" />
      <span className="grid">
        <span aria-hidden="true" className="invisible col-start-1 row-start-1">
          Re-command
        </span>
        <span aria-live="polite" className="col-start-1 row-start-1">
          {status === "done" ? "done" : "Re-command"}
        </span>
      </span>
    </MenuItem>
  );
}
