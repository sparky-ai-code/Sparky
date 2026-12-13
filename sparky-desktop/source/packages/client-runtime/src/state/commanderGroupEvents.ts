import type { CommanderGroupEvent } from "@sparky/contracts";

/**
 * Most recent group events the live feed keeps, across all groups. A group view
 * reads older events from the transcript (commanderGroup.listMessages), so this
 * only has to cover the gap between a read and the next push.
 */
export const COMMANDER_GROUP_LIVE_EVENT_LIMIT = 500;

/** Adds one pushed event to the recent list, dropping the oldest past the limit. */
export function appendRecentCommanderGroupEvent(
  recent: ReadonlyArray<CommanderGroupEvent>,
  event: CommanderGroupEvent,
  limit: number = COMMANDER_GROUP_LIVE_EVENT_LIMIT,
): ReadonlyArray<CommanderGroupEvent> {
  const next = [...recent, event];
  return next.length > limit ? next.slice(next.length - limit) : next;
}
