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
import { buildThreadGroupMenuItems, parseThreadGroupMenuAction } from "./threadGroupViews";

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

  // Returns the group id when the group exists afterwards, or null on failure.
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
          title: `A group named "${result.group?.name ?? name.trim()}" already exists`,
        });
      } else {
        commitGroups(result.groups);
      }
      return result.group?.id ?? null;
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

  // Deleting a group only unassigns its threads; they return to the main list.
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

  // Moving a thread into a collapsed group expands it, so the drop is visible.
  const moveThreadIntoGroup = useCallback(
    (threadId: string, groupId: string) => {
      const result = moveThreadToGroup(threadGroups, threadId, groupId);
      if (!result.ok) {
        reportError(result.message);
        return;
      }
      if (findThreadGroupId(threadGroups, threadId) !== groupId) {
        commitGroups(result.groups);
      }
      if (collapsedThreadGroupIds.includes(groupId)) {
        setCollapsedGroupIds(collapsedThreadGroupIds.filter((id) => id !== groupId));
      }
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

  const getThreadMenuItems = useCallback(
    (threadId: string) => buildThreadGroupMenuItems(threadGroups, threadId),
    [threadGroups],
  );

  // Returns true when the clicked context-menu id was a group action.
  const handleThreadMenuAction = useCallback(
    (clicked: string, threadId: string): boolean => {
      const action = parseThreadGroupMenuAction(clicked);
      if (!action) return false;
      if (action.type === "move") moveThreadIntoGroup(threadId, action.groupId);
      else removeThreadFromGroup(threadId);
      return true;
    },
    [moveThreadIntoGroup, removeThreadFromGroup],
  );

  return useMemo(
    () => ({
      threadGroups,
      collapsedThreadGroupIds,
      createGroup,
      renameGroup,
      deleteGroup,
      toggleGroupCollapsed,
      moveThreadIntoGroup,
      removeThreadFromGroup,
      getThreadMenuItems,
      handleThreadMenuAction,
    }),
    [
      collapsedThreadGroupIds,
      createGroup,
      deleteGroup,
      getThreadMenuItems,
      handleThreadMenuAction,
      moveThreadIntoGroup,
      removeThreadFromGroup,
      renameGroup,
      threadGroups,
      toggleGroupCollapsed,
    ],
  );
}

export type ThreadGroupsController = ReturnType<typeof useThreadGroups>;
