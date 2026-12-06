/**
 * Runs Commander settings changes through the Commander's inbox (spec section 3a),
 * so they execute one at a time, in arrival order, and never interleave their
 * read, write, and log steps.
 *
 * @module commander/settingsInbox
 */
import { createCommanderInbox, type CommanderInbox, type InboxEvent } from "./inbox.ts";
import {
  applyCommanderSettingChange,
  type SettingChangeOutcome,
  type SettingChangeRequest,
  type SettingsActionDeps,
} from "./settingsActions.ts";

export interface SettingsInboxOptions extends SettingsActionDeps {
  /** Activity-log hook for inbox status changes (queued, handling, done, failed). */
  readonly onInboxEvent?: (event: InboxEvent<SettingChangeRequest>) => void;
}

/**
 * One inbox per Commander. `send` returns the outcome of that change once it has
 * run; it never rejects for a gated, rejected, or failed change, because those
 * are normal outcomes.
 */
export function createSettingsInbox(
  options: SettingsInboxOptions,
): CommanderInbox<SettingChangeRequest, SettingChangeOutcome> {
  const onInboxEvent = options.onInboxEvent;
  return createCommanderInbox<SettingChangeRequest, SettingChangeOutcome>({
    handle: (request) => applyCommanderSettingChange(request, options),
    // Set the key only when there is a listener: `undefined` is not a valid value for it.
    ...(onInboxEvent !== undefined ? { onEvent: onInboxEvent } : {}),
  });
}
