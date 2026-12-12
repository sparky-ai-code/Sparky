import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

import { useServerThreadRouteState } from "../components/chat/RetainedChatStage";
import { finalizePromotedDraftThreadByRef, useComposerDraftStore } from "../composerDraftStore";
import { resolveThreadRouteRef } from "../threadRoutes";

// The chat itself is rendered by RetainedChatStage (see AppSidebarLayout), so it stays mounted
// while Settings is open. This route only keeps the redirect and draft-promotion effects.
function ChatThreadRouteView() {
  const navigate = useNavigate();
  const threadRef = Route.useParams({
    select: (params) => resolveThreadRouteRef(params),
  });
  const { bootstrapComplete, routeThreadExists, serverThreadStarted, environmentHasAnyThreads } =
    useServerThreadRouteState(threadRef);
  const draftThread = useComposerDraftStore((store) =>
    threadRef ? store.getDraftThreadByRef(threadRef) : null,
  );

  useEffect(() => {
    if (!threadRef || !bootstrapComplete) {
      return;
    }

    if (!routeThreadExists && environmentHasAnyThreads) {
      void navigate({ to: "/", replace: true });
    }
  }, [bootstrapComplete, environmentHasAnyThreads, navigate, routeThreadExists, threadRef]);

  useEffect(() => {
    if (!threadRef || !serverThreadStarted || !draftThread) {
      return;
    }
    finalizePromotedDraftThreadByRef(threadRef);
  }, [draftThread, serverThreadStarted, threadRef]);

  return null;
}

export const Route = createFileRoute("/_chat/$environmentId/$threadId")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { messageId?: string; focusRequestId?: string } => ({
    ...(typeof search.messageId === "string" && search.messageId.length > 0
      ? { messageId: search.messageId }
      : {}),
    ...(typeof search.focusRequestId === "string" && search.focusRequestId.length > 0
      ? { focusRequestId: search.focusRequestId }
      : {}),
  }),
  component: ChatThreadRouteView,
});
