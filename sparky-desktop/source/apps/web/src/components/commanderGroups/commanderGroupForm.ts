import {
  COMMANDER_GROUP_MAX_MEMBERS,
  COMMANDER_GROUP_NAME_MAX_CHARS,
  type CommanderGroupCreateInput,
} from "@sparky/contracts";

export interface CreateGroupDraft {
  readonly name: string;
  readonly commanderIds: readonly string[];
}

export type CreateGroupCheck =
  | { readonly ok: true; readonly input: CommanderGroupCreateInput }
  | { readonly ok: false; readonly error: string };

/**
 * Checks the create pop-up before anything is sent. The server checks again;
 * this only gives the user a message without a round trip.
 */
export function checkCreateGroupDraft(draft: CreateGroupDraft): CreateGroupCheck {
  const name = draft.name.trim();
  if (name.length === 0) return { ok: false, error: "Give the group a name." };
  if ([...name].length > COMMANDER_GROUP_NAME_MAX_CHARS) {
    return {
      ok: false,
      error: `Keep the name to ${COMMANDER_GROUP_NAME_MAX_CHARS} characters or fewer.`,
    };
  }
  const commanderIds = [...new Set(draft.commanderIds)];
  if (commanderIds.length > COMMANDER_GROUP_MAX_MEMBERS) {
    return {
      ok: false,
      error: `A group can hold up to ${COMMANDER_GROUP_MAX_MEMBERS} Commanders.`,
    };
  }
  return { ok: true, input: { name, commanderIds } };
}

/** Toggle one id in a selection, returning a new Set. */
export function toggleSelectedId(selected: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(selected);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}
