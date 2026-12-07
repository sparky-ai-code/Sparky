import { useCallback, useMemo } from "react";
import type { ThreadGroup } from "@sparky/contracts";
import {
  createThreadGroup,
  deleteThreadGroup,
  findThreadGroupId,
  moveThreadToGroup,
  removeThreadFromGroups,
  renameThreadGroup,
} from "@sparky/shared/threadGroups";

import {
  useClientSettings,
  usePrimarySettings,
  useUpdateClientSettings,
  useUpdatePrimarySettings,
} from "~/hooks/useSettings";
import { toastManager } from "../ui/toast";

// Thread groups are server settings (shared with Commander tools). Collapse
// state is per-device, so it lives in client settings.
export function useThreadGroups() {
  const threadGroups = usePrimarySettings((settings) => settings.threadGroups);
  const collapsedThreadGroupIds = useClientSettings(
    (settings) => settings.sidebarCollapsedThreadGroupIds,
  );
  const updatePrimarySettings = useUpdatePrimarySettings();
  const updateClientSettings = useUpdateClientSettings();

  const commitGroups = useCallback(
    (nextGroups: ThreadGroup[]) => {
      updatePrimarySettings({ threadGroups: nextGroups });
    },
    [updatePrimarySettings],
  );

  const setCollapsedGroupIds = useCallback(
    (ids: string[]) => {
      updateClientSettings({ sidebarCollapsedThreadGroupIds: ids });
    },
    [updateClientSettings],
  );

  const reportError = useCallback((title: string) => {
    toastManager.add({ type: "error", title });
  }, []);

  // Creates an empty folder. Returns the folder id, or null on failure.
  const createGroup = useCallback(
    (name: string): string | null => {
      const result = createThreadGroup(threadGroups, { id: crypto.randomUUID(), name });
      if (!result.ok) {
        reportError(result.message);
        return null;
      }
      if (!result.created) {
        toastManager.add({
          type: "info",
          title: `A folder named "${result.group?.name ?? name.trim()}" already exists`,
        });
      } else {
        commitGroups(result.groups);
      }
      return result.group?.id ?? null;
    },
    [commitGroups, reportError, threadGroups],
  );

  // Creates a folder (or reuses one with the same name) and moves the thread
  // into it in one settings write, so the new folder is never missing.
  const createGroupAndMoveThread = useCallback(
    (name: string, threadId: string): boolean => {
      const created = createThreadGroup(threadGroups, { id: crypto.randomUUID(), name });
      if (!created.ok || !created.group) {
        reportError(created.ok ? "Enter a name for the folder." : created.message);
        return false;
      }
      const moved = moveThreadToGroup(created.groups, threadId, created.group.id);
      if (!moved.ok) {
        reportError(moved.message);
        return false;
      }
      commitGroups(moved.groups);
      return true;
    },
    [commitGroups, reportError, threadGroups],
  );

  const renameGroup = useCallback(
    (groupId: string, name: string): boolean => {
      const current = threadGroups.find((group) => group.id === groupId);
      const result = renameThreadGroup(threadGroups, groupId, name);
      if (!result.ok) {
        reportError(result.message);
        return false;
      }
      if (current && result.group && result.group.name !== current.name) {
        commitGroups(result.groups);
      }
      return true;
    },
    [commitGroups, reportError, threadGroups],
  );

  // Deleting a folder only unassigns its threads; they return to the main list.
  const deleteGroup = useCallback(
    (groupId: string) => {
      commitGroups(deleteThreadGroup(threadGroups, groupId));
      if (collapsedThreadGroupIds.includes(groupId)) {
        setCollapsedGroupIds(collapsedThreadGroupIds.filter((id) => id !== groupId));
      }
    },
    [collapsedThreadGroupIds, commitGroups, setCollapsedGroupIds, threadGroups],
  );

  const toggleGroupCollapsed = useCallback(
    (groupId: string) => {
      setCollapsedGroupIds(
        collapsedThreadGroupIds.includes(groupId)
          ? collapsedThreadGroupIds.filter((id) => id !== groupId)
          : [...collapsedThreadGroupIds, groupId],
      );
    },
    [collapsedThreadGroupIds, setCollapsedGroupIds],
  );

  // Moving a thread into a collapsed folder expands it, so the move is visible.
  const moveThreadIntoGroup = useCallback(
    (threadId: string, groupId: string): boolean => {
      const result = moveThreadToGroup(threadGroups, threadId, groupId);
      if (!result.ok) {
        reportError(result.message);
        return false;
      }
      if (findThreadGroupId(threadGroups, threadId) !== groupId) {
        commitGroups(result.groups);
      }
      if (collapsedThreadGroupIds.includes(groupId)) {
        setCollapsedGroupIds(collapsedThreadGroupIds.filter((id) => id !== groupId));
      }
      return true;
    },
    [collapsedThreadGroupIds, commitGroups, reportError, setCollapsedGroupIds, threadGroups],
  );

  const removeThreadFromGroup = useCallback(
    (threadId: string) => {
      if (findThreadGroupId(threadGroups, threadId) === null) return;
      commitGroups(removeThreadFromGroups(threadGroups, threadId));
    },
    [commitGroups, threadGroups],
  );

  return useMemo(
    () => ({
      threadGroups,
      collapsedThreadGroupIds,
      createGroup,
      createGroupAndMoveThread,
      renameGroup,
      deleteGroup,
      toggleGroupCollapsed,
      moveThreadIntoGroup,
      removeThreadFromGroup,
    }),
    [
      collapsedThreadGroupIds,
      createGroup,
      createGroupAndMoveThread,
      deleteGroup,
      moveThreadIntoGroup,
      removeThreadFromGroup,
      renameGroup,
      threadGroups,
      toggleGroupCollapsed,
    ],
  );
}

export type ThreadGroupsController = ReturnType<typeof useThreadGroups>;
