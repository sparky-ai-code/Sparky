import type { ThreadGroup } from "@sparky/contracts";

// Pure helpers for sidebar thread groups. Both the web sidebar and the
// Commander thread tools use these so membership rules live in one place.
// Every helper returns new arrays and never mutates its input.

export const MAX_THREAD_GROUP_NAME_LENGTH = 80;

export type ThreadGroupUpdate =
  | {
      readonly ok: true;
      readonly groups: ThreadGroup[];
      readonly group: ThreadGroup | null;
      readonly created: boolean;
    }
  | { readonly ok: false; readonly message: string };

export function normalizeThreadGroupName(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

// Group names are unique case-insensitively so a Commander can target a group
// by name without ambiguity.
const isSameGroupName = (left: string, right: string): boolean =>
  left.toLocaleLowerCase() === right.toLocaleLowerCase();

function validateThreadGroupName(name: string): string | null {
  if (name.length === 0) return "Enter a name for the group.";
  if (name.length > MAX_THREAD_GROUP_NAME_LENGTH) {
    return `Group names can be at most ${MAX_THREAD_GROUP_NAME_LENGTH} characters.`;
  }
  return null;
}

/**
 * Creates a group, or returns the existing group with the same name
 * (`created: false`). `id` is used only when a new group is created.
 */
export function createThreadGroup(
  groups: readonly ThreadGroup[],
  input: { readonly id: string; readonly name: string },
): ThreadGroupUpdate {
  const name = normalizeThreadGroupName(input.name);
  const problem = validateThreadGroupName(name);
  if (problem) return { ok: false, message: problem };
  const existing = groups.find((group) => isSameGroupName(group.name, name));
  if (existing) {
    return { ok: true, groups: [...groups], group: existing, created: false };
  }
  const group: ThreadGroup = { id: input.id, name, threadIds: [] };
  return { ok: true, groups: [...groups, group], group, created: true };
}

export function renameThreadGroup(
  groups: readonly ThreadGroup[],
  groupId: string,
  name: string,
): ThreadGroupUpdate {
  const normalized = normalizeThreadGroupName(name);
  const problem = validateThreadGroupName(normalized);
  if (problem) return { ok: false, message: problem };
  if (!groups.some((group) => group.id === groupId)) {
    return { ok: false, message: "This group no longer exists." };
  }
  if (groups.some((group) => group.id !== groupId && isSameGroupName(group.name, normalized))) {
    return { ok: false, message: `A group named "${normalized}" already exists.` };
  }
  const nextGroups = groups.map((group) =>
    group.id === groupId ? { ...group, name: normalized } : group,
  );
  return {
    ok: true,
    groups: nextGroups,
    group: nextGroups.find((group) => group.id === groupId) ?? null,
    created: false,
  };
}

/** Deleting a group leaves its threads ungrouped; the threads themselves are untouched. */
export function deleteThreadGroup(groups: readonly ThreadGroup[], groupId: string): ThreadGroup[] {
  return groups.filter((group) => group.id !== groupId);
}

/** Puts a thread in the target group and removes it from every other group. */
export function moveThreadToGroup(
  groups: readonly ThreadGroup[],
  threadId: string,
  groupId: string,
): ThreadGroupUpdate {
  const target = groups.find((group) => group.id === groupId);
  if (!target) return { ok: false, message: "This group no longer exists." };
  const nextGroups = groups.map((group) => {
    if (group.id === groupId) {
      return group.threadIds.includes(threadId)
        ? group
        : { ...group, threadIds: [...group.threadIds, threadId] };
    }
    return group.threadIds.includes(threadId)
      ? { ...group, threadIds: group.threadIds.filter((id) => id !== threadId) }
      : group;
  });
  return {
    ok: true,
    groups: nextGroups,
    group: nextGroups.find((group) => group.id === groupId) ?? null,
    created: false,
  };
}

export function removeThreadFromGroups(
  groups: readonly ThreadGroup[],
  threadId: string,
): ThreadGroup[] {
  return groups.map((group) =>
    group.threadIds.includes(threadId)
      ? { ...group, threadIds: group.threadIds.filter((id) => id !== threadId) }
      : group,
  );
}

/**
 * The group a thread belongs to, or null. If stored data lists a thread in
 * more than one group, the first group wins.
 */
export function findThreadGroupId(groups: readonly ThreadGroup[], threadId: string): string | null {
  return groups.find((group) => group.threadIds.includes(threadId))?.id ?? null;
}
