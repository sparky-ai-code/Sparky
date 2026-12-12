import { type ScopedThreadRef } from "@sparky/contracts";
import { useLocation, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";

import { threadHasStarted } from "../ChatView.logic";
import ChatView from "../ChatView";
import { SplitChatView } from "../../SplitChatView";
import { DraftId, useComposerDraftStore } from "../../composerDraftStore";
import { useEnvironmentQuery } from "../../state/query";
import { environmentShell } from "../../state/shell";
import {
  useEnvironmentThreadRefs,
  useThreadDetail,
  useThreadShell,
} from "../../state/entities";
import { type ThreadRouteTarget } from "../../threadRoutes";
import { SidebarInset } from "../ui/sidebar";
import {
  chatRouteTargetFromMatch,
  findChatRouteMatch,
  focusRequestFromChatSearch,
  resolveChatStageTarget,
} from "./retainedChatStage.logic";

/**
 * Availability of a server thread route. Shared by the thread route (redirects) and the stage
 * (rendering) so both agree on when the thread is ready to show.
 */
export function useServerThreadRouteState(threadRef: ScopedThreadRef | null) {
  const shell = useEnvironmentQuery(
    threadRef === null ? null : environmentShell.stateAtom(threadRef.environmentId),
  );
  const serverThreadShell = useThreadShell(threadRef);
  const serverThreadDetail = useThreadDetail(threadRef);
  const environmentThreadRefs = useEnvironmentThreadRefs(threadRef?.environmentId ?? null);
  const draftThreadExists = useComposerDraftStore((store) =>
    threadRef ? store.getDraftThreadByRef(threadRef) !== null : false,
  );
  const environmentHasDraftThreads = useComposerDraftStore((store) => {
    if (!threadRef) {
      return false;
    }
    return store.hasDraftThreadsInEnvironment(threadRef.environmentId);
  });
  const bootstrapComplete = shell.data?.snapshot._tag === "Some";
  const threadExists = serverThreadShell !== null || serverThreadDetail !== null;

  return {
    bootstrapComplete,
    routeThreadExists: threadExists || draftThreadExists,
    serverThreadStarted: threadHasStarted(serverThreadDetail),
    environmentHasAnyThreads: environmentThreadRefs.length > 0 || environmentHasDraftThreads,
  };
}

function ServerChatStage({
  threadRef,
  focusRequest,
}: {
  threadRef: ScopedThreadRef;
  focusRequest: ReturnType<typeof focusRequestFromChatSearch>;
}) {
  const { bootstrapComplete, routeThreadExists } = useServerThreadRouteState(threadRef);
  if (!bootstrapComplete || !routeThreadExists) {
    return null;
  }

  // The timeline owns the list ref and row indices, so it performs the jump.
  return (
    <SplitChatView
      environmentId={threadRef.environmentId}
      threadId={threadRef.threadId}
      routeKind="server"
      focusRequest={focusRequest}
    />
  );
}

function DraftChatStage({ draftId }: { draftId: DraftId }) {
  const draftSession = useComposerDraftStore((store) => store.getDraftSession(draftId));
  if (!draftSession) {
    return null;
  }

  return (
    <SidebarInset className="h-svh min-h-0 overflow-hidden overscroll-y-none bg-background text-foreground md:h-dvh">
      <ChatView
        draftId={draftId}
        environmentId={draftSession.environmentId}
        threadId={draftSession.threadId}
        routeKind="draft"
        forceExpandedMobileComposer
      />
    </SidebarInset>
  );
}

/**
 * Renders the active chat thread outside the router outlet. Opening Settings swaps the outlet to
 * the sibling /settings route, which would unmount the chat; keeping it here lets the chat stay
 * mounted (state, scroll and rendered content intact) behind the Settings dialog.
 */
export function RetainedChatStage() {
  const pathname = useLocation({ select: (location) => location.pathname });
  const chatMatch = useRouterState({ select: (state) => findChatRouteMatch(state.matches) });
  const routeTarget = useMemo<ThreadRouteTarget | null>(
    () => chatRouteTargetFromMatch(chatMatch),
    [chatMatch],
  );
  const focusRequest = useMemo(
    () => focusRequestFromChatSearch(chatMatch?.search),
    [chatMatch],
  );
  const [retainedTarget, setRetainedTarget] = useState<ThreadRouteTarget | null>(null);

  const target = resolveChatStageTarget({ pathname, routeTarget, retainedTarget });

  useEffect(() => {
    setRetainedTarget(target);
  }, [target]);

  if (!target) {
    return null;
  }

  if (target.kind === "draft") {
    return <DraftChatStage draftId={target.draftId} />;
  }

  return (
    <ServerChatStage
      threadRef={target.threadRef}
      focusRequest={routeTarget?.kind === "server" ? focusRequest : undefined}
    />
  );
}
