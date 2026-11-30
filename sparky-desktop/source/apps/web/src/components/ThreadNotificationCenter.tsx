import { scopedThreadKey } from "@sparky/client-runtime/environment";
import type { EnvironmentThreadShell } from "@sparky/client-runtime/state/shell";
import type { ScopedThreadRef, TurnId } from "@sparky/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo } from "react";

import { renderNotificationBadgeDataUrl, isWindowsUserAgent } from "../notificationBadgeIcon";
import { useThreadDetail, useThreadShells } from "../state/entities";
import { useThreadNotificationStore } from "../threadNotificationStore";
import { buildThreadRouteParams } from "../threadRoutes";
import {
  AGENT_NOTIFICATION_FALLBACK_BODY,
  advanceTurnTracking,
  buildAgentFailureNotificationBody,
  buildAgentNotificationBody,
  resolveAssistantMessageForTurn,
  type TurnTrackingState,
} from "./agentCompletionNotification";

// Lives outside React so tracking survives the watcher unmounting when the
// sidebar list changes. Without this, a finished turn could be announced twice.
const turnTrackingByThreadKey = new Map<string, TurnTrackingState>();

const NOTIFICATION_TITLE_MAX_CHARS = 120;

function notifyFinishedThread(input: {
  readonly threadRef: ScopedThreadRef;
  readonly title: string;
  readonly body: string;
}): void {
  useThreadNotificationStore.getState().recordFinishedThread(scopedThreadKey(input.threadRef));
  const showNotification = window.desktopBridge?.showNotification;
  if (typeof showNotification !== "function") return;
  void showNotification({
    title: input.title.slice(0, NOTIFICATION_TITLE_MAX_CHARS),
    body: input.body,
    threadRef: input.threadRef,
  }).catch((error: unknown) => {
    console.error("Failed to show agent completion notification.", error);
  });
}

/** Waits for a completed turn's final reply to arrive, then notifies with its text. */
function CompletedReplyNotifier(props: {
  readonly threadRef: ScopedThreadRef;
  readonly title: string;
  readonly turnId: TurnId;
}) {
  const { threadRef, title, turnId } = props;
  const detail = useThreadDetail(threadRef);

  useEffect(() => {
    if (detail === null) return;
    const latestTurn = detail.latestTurn;
    // Only read the reply once the turn is complete, so a partial message is never shown.
    if (latestTurn?.turnId !== turnId || latestTurn.completedAt === null) return;

    const threadKey = scopedThreadKey(threadRef);
    if (!useThreadNotificationStore.getState().claimAwaitingReply(threadKey, turnId)) return;

    const reply = resolveAssistantMessageForTurn(detail.messages, turnId);
    notifyFinishedThread({
      threadRef,
      title,
      body: reply ? buildAgentNotificationBody(reply.text) : AGENT_NOTIFICATION_FALLBACK_BODY,
    });
  }, [detail, threadRef, title, turnId]);

  return null;
}

function ThreadTurnWatcher(props: { readonly shell: EnvironmentThreadShell }) {
  const { shell } = props;
  const threadRef = useMemo<ScopedThreadRef>(
    () => ({ environmentId: shell.environmentId, threadId: shell.id }),
    [shell.environmentId, shell.id],
  );
  const threadKey = scopedThreadKey(threadRef);
  const awaitingTurnId = useThreadNotificationStore(
    (state) => state.awaitingReplyByThreadKey[threadKey] ?? null,
  );

  useEffect(() => {
    const previous = turnTrackingByThreadKey.get(threadKey) ?? null;
    const { state, outcome } = advanceTurnTracking(previous, {
      latestTurn: shell.latestTurn,
      session: shell.session,
    });
    turnTrackingByThreadKey.set(threadKey, state);
    if (outcome === null) return;

    if (outcome.kind === "failed") {
      notifyFinishedThread({
        threadRef,
        title: shell.title,
        body: buildAgentFailureNotificationBody(outcome.lastError),
      });
      return;
    }
    // Completed turns need the reply text, which the thread detail provides.
    useThreadNotificationStore.getState().setAwaitingReply(threadKey, outcome.turnId);
  }, [shell, threadKey, threadRef]);

  if (awaitingTurnId === null) return null;
  return (
    <CompletedReplyNotifier threadRef={threadRef} title={shell.title} turnId={awaitingTurnId} />
  );
}

/**
 * Desktop-only. Watches every thread, not just the one on screen, so a
 * background thread that finishes still notifies, counts toward the badge, and
 * opens its thread when clicked.
 */
export function ThreadNotificationCenter() {
  const navigate = useNavigate();
  const shells = useThreadShells();
  const pendingCount = useThreadNotificationStore((state) => state.pendingThreadKeys.size);

  useEffect(() => {
    const onNotificationActivated = window.desktopBridge?.onNotificationActivated;
    if (typeof onNotificationActivated !== "function") return;
    return onNotificationActivated((threadRef) => {
      void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(threadRef) });
    });
  }, [navigate]);

  useEffect(() => {
    const onWindowFocus = () => useThreadNotificationStore.getState().acknowledgeViewedThread();
    window.addEventListener("focus", onWindowFocus);
    return () => window.removeEventListener("focus", onWindowFocus);
  }, []);

  useEffect(() => {
    const setAppBadge = window.desktopBridge?.setAppBadge;
    if (typeof setAppBadge !== "function") return;
    const overlayDataUrl =
      pendingCount > 0 && isWindowsUserAgent(navigator.userAgent)
        ? renderNotificationBadgeDataUrl(pendingCount)
        : null;
    void setAppBadge({ count: pendingCount, overlayDataUrl }).catch((error: unknown) => {
      console.error("Failed to update the app badge.", error);
    });
  }, [pendingCount]);

  return (
    <>
      {shells.map((shell) => (
        <ThreadTurnWatcher
          key={scopedThreadKey({ environmentId: shell.environmentId, threadId: shell.id })}
          shell={shell}
        />
      ))}
    </>
  );
}
