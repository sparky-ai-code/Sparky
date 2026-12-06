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
const NO_TURNS: ReadonlyArray<TurnId> = [];

function showThreadNotification(input: {
  readonly threadRef: ScopedThreadRef;
  readonly title: string;
  readonly body: string;
}): void {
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

/**
 * Waits for one finished turn's reply to be available, then notifies with its
 * text. Each finished turn is claimed separately, so a later turn in the same
 * thread cannot cancel an earlier turn's notification.
 */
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
    // The turn is still streaming in the detail, so its reply is not final yet.
    if (latestTurn?.turnId === turnId && latestTurn.completedAt === null) return;

    const threadKey = scopedThreadKey(threadRef);
    if (!useThreadNotificationStore.getState().claimAwaitingReply(threadKey, turnId)) return;

    // If the detail has already moved on to a newer turn, this turn's reply is
    // either in the history or never arrives, so the fallback body is used.
    const reply = resolveAssistantMessageForTurn(detail.messages, turnId);
    showThreadNotification({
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
  const awaitingTurnIds = useThreadNotificationStore(
    (state) => state.awaitingReplyTurnIdsByThreadKey[threadKey] ?? NO_TURNS,
  );

  useEffect(() => {
    // Hidden Commander background threads have no sidebar entry and no
    // notifications: skip tracking, the unread badge and the reply watcher.
    if (shell.hidden === true) return;
    const previous = turnTrackingByThreadKey.get(threadKey) ?? null;
    const { state, outcome } = advanceTurnTracking(previous, {
      latestTurn: shell.latestTurn,
      session: shell.session,
    });
    turnTrackingByThreadKey.set(threadKey, state);
    if (outcome === null) return;

    // Count the thread as unread as soon as its turn finishes, so the badge
    // does not depend on the reply text loading.
    const store = useThreadNotificationStore.getState();
    store.recordFinishedThread(threadKey);

    if (outcome.kind === "failed") {
      showThreadNotification({
        threadRef,
        title: shell.title,
        body: buildAgentFailureNotificationBody(outcome.lastError),
      });
      return;
    }
    // Completed turns need the reply text, which the thread detail provides.
    store.addAwaitingReply(threadKey, outcome.turnId);
  }, [shell, threadKey, threadRef]);

  return (
    <>
      {awaitingTurnIds.map((turnId) => (
        <CompletedReplyNotifier
          key={turnId}
          threadRef={threadRef}
          title={shell.title}
          turnId={turnId}
        />
      ))}
    </>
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
    const bridge = window.desktopBridge;
    const take = bridge?.takeNotificationActivations;
    if (bridge === undefined || typeof take !== "function") return;
    let disposed = false;
    // Drain the queue on mount and whenever a click nudges us. Navigate to the
    // most recent click, since it is the one the user just made.
    const drain = () => {
      void take()
        .then((threadRefs) => {
          if (disposed) return;
          const latest = threadRefs[threadRefs.length - 1];
          if (latest === undefined) return;
          void navigate({
            to: "/$environmentId/$threadId",
            params: buildThreadRouteParams(latest),
          });
        })
        .catch((error: unknown) => {
          console.error("Failed to read pending notification activations.", error);
        });
    };
    drain();
    const unsubscribe = bridge.onNotificationActivated?.(drain);
    return () => {
      disposed = true;
      unsubscribe?.();
    };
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
