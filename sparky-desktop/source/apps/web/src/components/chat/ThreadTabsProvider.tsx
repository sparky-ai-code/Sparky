import { scopeProjectRef, scopeThreadRef } from "@sparky/client-runtime/environment";
import { EnvironmentId, UNSCOPED_CHAT_PROJECT_ID, type CommanderIcon } from "@sparky/contracts";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { useComposerDraftStore } from "../../composerDraftStore";
import { useCommanderActions } from "../../hooks/useCommanderActions";
import { useHandleNewThread } from "../../hooks/useHandleNewThread";
import { getLocalStorageItem, setLocalStorageItem } from "../../hooks/useLocalStorage";
import { startNewThreadFromContext } from "../../lib/chatThreadActions";
import { useProjects, useThreadShells } from "../../state/entities";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { buildThreadRouteParams } from "../../threadRoutes";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { chatRouteTargetFromMatch, findChatRouteMatch } from "./retainedChatStage.logic";
import {
  nextThreadTabOnClose,
  normalizeOpenThreadTabs,
  OPEN_THREAD_TABS_STORAGE_KEY,
  OpenThreadTabsSchema,
  RECENTLY_CLOSED_TAB_LIMIT,
  rememberThreadTab,
  threadTabKey,
  type OpenThreadTab,
} from "./threadTabs.logic";

export interface ThreadTabItem {
  readonly key: string;
  readonly target: OpenThreadTab;
  readonly title: string;
  readonly project: string | undefined;
  readonly serverModel: string | null;
  readonly commanderIcon: CommanderIcon | null;
}

interface ThreadTabsState {
  readonly activeKey: string | null;
  readonly tabs: ReadonlyArray<ThreadTabItem>;
  readonly recentlyClosed: ReadonlyArray<ThreadTabItem>;
  readonly close: (tab: ThreadTabItem) => Promise<void>;
  readonly open: (tab: ThreadTabItem) => Promise<void>;
  readonly newChat: () => Promise<void>;
}

const ThreadTabsContext = createContext<ThreadTabsState | null>(null);

export function useThreadTabs(): ThreadTabsState | null {
  return use(ThreadTabsContext);
}

function restoreOpenTabs(): ReadonlyArray<OpenThreadTab> {
  try {
    const saved = getLocalStorageItem(OPEN_THREAD_TABS_STORAGE_KEY, OpenThreadTabsSchema);
    return normalizeOpenThreadTabs(saved ?? []);
  } catch {
    // Corrupt/disabled local storage should not block the session or restore unknown routes.
    return [];
  }
}

function showNavigationError(title: string, error: unknown) {
  toastManager.add(
    stackedThreadToast({
      type: "error",
      title,
      description: error instanceof Error ? error.message : "Please try again.",
    }),
  );
}

export function ThreadTabsProvider({ children }: { readonly children: ReactNode }) {
  const navigate = useNavigate();
  const match = useRouterState({ select: (state) => findChatRouteMatch(state.matches) });
  const route = useMemo(() => chatRouteTargetFromMatch(match), [match]);
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const { handleNewThread, ...newChatContext } = useHandleNewThread();
  const drafts = useComposerDraftStore((state) => state.draftThreadsByThreadKey);
  const shellRows = useThreadShells();
  const { environmentId: commanderEnvironmentId, commanderIcons } = useCommanderActions();
  const projects = useProjects();
  const [savedTabs, setSavedTabs] = useState(restoreOpenTabs);
  const [closedTabs, setClosedTabs] = useState<ReadonlyArray<OpenThreadTab>>([]);
  const switchingRef = useRef(false);

  const active = useMemo<OpenThreadTab | null>(() => {
    if (!route || route.kind === "server") return route;
    const draft = drafts[route.draftId];
    return draft
      ? { ...route, threadRef: scopeThreadRef(draft.environmentId, draft.threadId) }
      : null;
  }, [drafts, route]);
  const activeKey = active ? threadTabKey(active) : null;

  const { tabs, recentlyClosed } = useMemo(() => {
    const expected = active ? rememberThreadTab(savedTabs, active) : savedTabs;
    // Resolve metadata only from live workspace state, never persisted labels or content.
    const knownKeys = new Set([...expected, ...closedTabs].map(threadTabKey));
    const shells = new Map(
      shellRows
        .filter((shell) =>
          knownKeys.has(
            threadTabKey({
              kind: "server",
              threadRef: scopeThreadRef(shell.environmentId, shell.id),
            }),
          ),
        )
        .map(
          (shell) =>
            [
              threadTabKey({
                kind: "server",
                threadRef: scopeThreadRef(shell.environmentId, shell.id),
              }),
              shell,
            ] as const,
        ),
    );
    const findProjectName = (environmentId: EnvironmentId, projectId: string) =>
      projects.find(
        (project) => project.environmentId === environmentId && project.id === projectId,
      )?.title;

    const resolve = (target: OpenThreadTab): ThreadTabItem | null => {
      const key = threadTabKey(target);
      const draft = target.kind === "draft" ? drafts[target.draftId] : undefined;
      const shell = shells.get(key);
      if (draft)
        return {
          key,
          target,
          title: "New thread",
          serverModel: null,
          commanderIcon: null,
          project: findProjectName(draft.environmentId, draft.projectId),
        };
      // A persisted draft can outlive its composer record after it has been sent.
      // The matching server thread still owns the same tab slot.
      if (!shell || shell.archivedAt !== null || shell.hidden) return null;
      return {
        key,
        target: { kind: "server", threadRef: target.threadRef },
        title: shell.title,
        serverModel: shell.modelSelection.model,
        commanderIcon:
          shell.environmentId === commanderEnvironmentId
            ? (commanderIcons.get(shell.id) ?? null)
            : null,
        project: findProjectName(shell.environmentId, shell.projectId),
      };
    };
    const tabs = expected.flatMap((target) => resolve(target) ?? []);
    const openKeys = new Set(tabs.map((tab) => tab.key));
    return {
      tabs,
      recentlyClosed: closedTabs.flatMap((target) => {
        if (openKeys.has(threadTabKey(target))) return [];
        return resolve(target) ?? [];
      }),
    };
  }, [
    active,
    closedTabs,
    commanderEnvironmentId,
    commanderIcons,
    drafts,
    projects,
    savedTabs,
    shellRows,
  ]);

  const currentTab = tabs.find((tab) => tab.key === activeKey);
  useEffect(() => {
    if (currentTab) setSavedTabs((previous) => rememberThreadTab(previous, currentTab.target));
  }, [currentTab]);

  useEffect(() => {
    try {
      setLocalStorageItem(OPEN_THREAD_TABS_STORAGE_KEY, savedTabs, OpenThreadTabsSchema);
    } catch {
      // In-memory state remains usable if profile storage is disabled or full.
    }
  }, [savedTabs]);

  const open = useCallback(
    async (tab: ThreadTabItem, replace = false) => {
      if (tab.target.kind === "draft") {
        await navigate({ to: "/draft/$draftId", params: { draftId: tab.target.draftId }, replace });
        return;
      }
      await navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(tab.target.threadRef),
        replace,
      });
    },
    [navigate],
  );

  const close = useCallback(
    async (tab: ThreadTabItem) => {
      if (switchingRef.current) return;
      switchingRef.current = true;
      try {
        if (tab.key === activeKey) {
          const neighbor = nextThreadTabOnClose(tabs, tab.key);
          if (neighbor) await open(neighbor, true);
          else await navigate({ to: "/", search: { tabs: "empty" }, replace: true });
        }
        // A tab is only a view. Closing it doesn't archive, delete, stop runs, or clear drafts.
        setSavedTabs((previous) =>
          previous.filter((candidate) => threadTabKey(candidate) !== tab.key),
        );
        setClosedTabs((previous) =>
          [
            tab.target,
            ...previous.filter((candidate) => threadTabKey(candidate) !== tab.key),
          ].slice(0, RECENTLY_CLOSED_TAB_LIMIT),
        );
      } catch (error) {
        showNavigationError("Could not close tab", error);
      } finally {
        switchingRef.current = false;
      }
    },
    [activeKey, navigate, open, tabs],
  );

  const reopen = useCallback(
    async (tab: ThreadTabItem) => {
      try {
        await open(tab);
      } catch (error) {
        showNavigationError("Could not open thread", error);
      }
    },
    [open],
  );

  const { activeDraftThread, activeThread, defaultProjectRef } = newChatContext;
  const newChat = useCallback(async () => {
    if (switchingRef.current) return;
    switchingRef.current = true;
    try {
      const opened = await startNewThreadFromContext({
        activeDraftThread,
        activeThread: activeThread ?? undefined,
        defaultProjectRef,
        handleNewThread,
      });
      if (!opened) {
        await handleNewThread(
          scopeProjectRef(
            primaryEnvironmentId ?? EnvironmentId.make("local"),
            UNSCOPED_CHAT_PROJECT_ID,
          ),
          { envMode: "local" },
        );
      }
    } catch (error) {
      showNavigationError("Could not create chat", error);
    } finally {
      switchingRef.current = false;
    }
  }, [activeDraftThread, activeThread, defaultProjectRef, handleNewThread, primaryEnvironmentId]);

  return (
    <ThreadTabsContext.Provider
      value={useMemo(
        () => ({ activeKey, tabs, recentlyClosed, close, open: reopen, newChat }),
        [activeKey, tabs, recentlyClosed, close, reopen, newChat],
      )}
    >
      {children}
    </ThreadTabsContext.Provider>
  );
}
