import { scopedThreadKey } from "@sparky/client-runtime/environment";
import type { EnvironmentThreadShell } from "@sparky/client-runtime/state/shell";
import type { ScopedThreadRef, TurnId } from "@sparky/contracts";
import { useNavigate, useRouter } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useEffect, useMemo } from "react";

import { useAccountState } from "../account/AccountAuthProvider";
import { getLocalStorageItem } from "../hooks/useLocalStorage";
import { useClientSettings, useClientSettingsPreferencesKnown } from "../hooks/useSettings";
import { renderNotificationBadgeDataUrl, isWindowsUserAgent } from "../notificationBadgeIcon";
import {
  readThreadDetail,
  useEnvironmentShellLive,
  useThreadDetail,
  useThreadShells,
} from "../state/entities";
import { useThreadNotificationStore } from "../threadNotificationStore";
import { buildThreadRouteParams } from "../threadRoutes";
import {
  AGENT_NOTIFICATION_FALLBACK_BODY,
  type AgentAttentionKind,
  type AttentionTrackingState,
  advanceAttentionTracking,
  advanceTurnTracking,
  buildAgentAttentionBody,
  buildAgentFailureNotificationBody,
  buildAgentNotificationBody,
  resolveAssistantMessageForTurn,
  type TurnTrackingState,
} from "./agentCompletionNotification";
import { quietCompletionKey, silenceFocusedCompletion } from "./attention/focusedCompletion";
import { chatRouteTargetFromMatch, findChatRouteMatch } from "./chat/retainedChatStage.logic";

// Lives outside React so tracking survives the watcher unmounting when the
// sidebar list changes. Without this, a finished turn could be announced twice.
const turnTrackingByThreadKey = new Map<string, TurnTrackingState>();
const attentionTrackingByThreadKey = new Map<string, AttentionTrackingState>();
// A request that rose while saved settings were still loading. It is announced
// once they load, if the request is still open and the switch is on.
const deferredAttentionByThreadKey = new Map<string, AgentAttentionKind>();

const NOTIFICATION_TITLE_MAX_CHARS = 120;
const NO_TURNS: ReadonlyArray<TurnId> = [];

function showThreadNotification(input: {
  readonly threadRef: ScopedThreadRef;
  readonly title: string;
  readonly body: string;
}): void {
  const showNotification = window.desktopBridge?.showNotification;
  if (typeof showNotification !== "function") return;
  console.info("[done-notify] showNotification", {
    threadId: input.threadRef.threadId,
    at: Date.now(),
  });
  void showNotification({
    title: input.title.slice(0, NOTIFICATION_TITLE_MAX_CHARS),
    body: input.body,
    threadRef: input.threadRef,
  }).catch((error: unknown) => {
    console.error("Failed to show agent completion notification.", error);
  });
}

/**
 * Keeps one thread's detail subscribed while its turn is in progress. The
 * detail stream is lazy, so without this the completion notification would wait
 * for a fresh subscription and snapshot after the turn had already finished.
 */
function ThreadDetailWarmer(props: { readonly threadRef: ScopedThreadRef }) {
  useThreadDetail(props.threadRef);
  return null;
}

function isTurnInProgress(shell: EnvironmentThreadShell): boolean {
  return (
    shell.latestTurn?.state === "running" ||
    (shell.session?.status === "running" && shell.session.activeTurnId != null)
  );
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
  const router = useRouter();
  const account = useAccountState();
  const preferenceKey =
    account.status === "loading" || account.status === "error"
      ? null
      : quietCompletionKey(account.user?.id ?? null);

  useEffect(() => {
    if (detail === null) return;
    const latestTurn = detail.latestTurn;
    // The turn is still streaming in the detail, so its reply is not final yet.
    if (latestTurn?.turnId === turnId && latestTurn.completedAt === null) return;

    const threadKey = scopedThreadKey(threadRef);
    if (!useThreadNotificationStore.getState().claimAwaitingReply(threadKey, turnId)) return;

    // Only a successful completion is quieted. Always claim it first so a
    // later focus change cannot replay it. Attention and failures are separate.
    let quiet = false;
    if (preferenceKey !== null) {
      try {
        quiet = getLocalStorageItem(preferenceKey, Schema.Boolean) === true;
      } catch {
        // Unavailable preferences retain the previous banner behavior.
      }
    }
    if (
      quiet &&
      silenceFocusedCompletion({
        enabled: quiet,
        ref: threadRef,
        current: chatRouteTargetFromMatch(findChatRouteMatch(router.state.matches)),
        viewedThreadKey: useThreadNotificationStore.getState().viewedThreadKey,
        focused: document.hasFocus(),
        visible: document.visibilityState === "visible",
        covered: document.querySelector('[role="dialog"], [role="alertdialog"]') !== null,
      })
    )
      return;

    // If the detail has already moved on to a newer turn, this turn's reply is
    // either in the history or never arrives, so the fallback body is used.
    const reply = resolveAssistantMessageForTurn(detail.messages, turnId);
    showThreadNotification({
      threadRef,
      title,
      body: reply ? buildAgentNotificationBody(reply.text) : AGENT_NOTIFICATION_FALLBACK_BODY,
    });
  }, [detail, preferenceKey, router, threadRef, title, turnId]);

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
  const notifyOnAgentAttention = useClientSettings((settings) => settings.notifyOnAgentAttention);
  // Until saved settings are read, the preference reads as its default, so it cannot be
  // trusted. A failed read keeps this false, so attention stays deferred until a retry works.
  const preferenceKnown = useClientSettingsPreferencesKnown();
  const shellLive = useEnvironmentShellLive(shell.environmentId);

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
    console.info("[done-notify] completion observed", {
      threadId: shell.id,
      kind: outcome.kind,
      at: Date.now(),
    });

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

  useEffect(() => {
    // Same rule as turn tracking: hidden Commander threads never notify.
    if (shell.hidden === true) return;
    // Cached shells can predate the server's state, so the baseline is taken
    // only from a synchronized shell. Otherwise a request that was already
    // pending at launch would look like a new one.
    if (!shellLive) return;

    // State is recorded even when the setting is off, so turning it back on
    // does not announce requests that were already waiting.
    const previous = attentionTrackingByThreadKey.get(threadKey) ?? null;
    const { state, attention } = advanceAttentionTracking(previous, shell);
    attentionTrackingByThreadKey.set(threadKey, state);
    // A request raised before saved settings load is held until they do, so
    // the notifications switch is read from its saved value.
    if (attention !== null) deferredAttentionByThreadKey.set(threadKey, attention);

    const pending = deferredAttentionByThreadKey.get(threadKey);
    if (pending === undefined || !preferenceKnown) return;
    deferredAttentionByThreadKey.delete(threadKey);
    const stillBlocked =
      pending === "approval" ? shell.hasPendingApprovals : shell.hasPendingUserInput;
    if (!notifyOnAgentAttention || !stillBlocked) return;

    // The thread on screen in a focused window is already in front of the user.
    const { viewedThreadKey } = useThreadNotificationStore.getState();
    if (viewedThreadKey === threadKey && document.hasFocus()) return;

    // The shell and the detail stream are separate subscriptions, so cached
    // activities can name a request the shell has already moved past. Use them
    // only once the detail has caught up with the shell.
    const detail = readThreadDetail(threadRef);
    const caughtUp = detail !== null && detail.updatedAt === shell.updatedAt;
    const activities = caughtUp ? detail.activities : [];

    useThreadNotificationStore.getState().recordFinishedThread(threadKey);
    showThreadNotification({
      threadRef,
      title: shell.title,
      body: buildAgentAttentionBody(pending, activities),
    });
  }, [notifyOnAgentAttention, preferenceKnown, shell, shellLive, threadKey, threadRef]);

  return (
    <>
      {isTurnInProgress(shell) ? <ThreadDetailWarmer threadRef={threadRef} /> : null}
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
