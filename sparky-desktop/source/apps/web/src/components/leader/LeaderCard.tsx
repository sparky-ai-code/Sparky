import { memo, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { EnvironmentId, ThreadId } from "@sparky/contracts";
import { scopeThreadRef } from "@sparky/client-runtime/environment";
import type { OrchestrationThreadActivity } from "@sparky/contracts";

import { useThread, useThreadActivities } from "../../state/entities";
import { LeaderAvatar } from "./LeaderAvatar";
import { describeLeaderActivity, deriveLeaderAvatarState } from "./leaderModel";
import "./leader.css";

const BUBBLE_TTL_MS = 6_000;
const MAX_VISIBLE_BUBBLES = 3;
const AVATAR_SIZE_PX = 80;

interface LeaderBubble {
  readonly id: string;
  readonly text: string;
}

/**
 * Bubbles for the newest activities that still deserve a line. Ages out
 * on a one-second tick so old lines disappear without new activity.
 */
function useRecentLeaderBubbles(
  activities: ReadonlyArray<OrchestrationThreadActivity>,
): ReadonlyArray<LeaderBubble> {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  return useMemo(() => {
    const bubbles: LeaderBubble[] = [];
    for (const activity of activities.slice(-12)) {
      const createdAtMs = Date.parse(activity.createdAt);
      if (Number.isNaN(createdAtMs) || nowMs - createdAtMs > BUBBLE_TTL_MS) {
        continue;
      }
      const text = describeLeaderActivity(activity);
      if (text) {
        bubbles.push({ id: activity.id, text });
      }
    }
    return bubbles.slice(-MAX_VISIBLE_BUBBLES);
  }, [activities, nowMs]);
}

interface LeaderCardProps {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly name: string;
  readonly mascotId: string;
  readonly onOpen: () => void;
}

/**
 * Leader entry pinned to the top of the sidebar. The avatar animates with the
 * leader thread's state; activity appears as short bubbles, and the status line
 * shimmers while the leader works.
 */
export const LeaderCard = memo(function LeaderCard({
  environmentId,
  threadId,
  name,
  mascotId,
  onOpen,
}: LeaderCardProps) {
  const ref = useMemo(() => scopeThreadRef(environmentId, threadId), [environmentId, threadId]);
  const thread = useThread(ref);
  const activities = useThreadActivities(ref);
  const bubbles = useRecentLeaderBubbles(activities);
  const avatarState = deriveLeaderAvatarState(thread?.latestTurn?.state);

  // The label is drawn into document.body just above the mascot, so the
  // sidebar's scroll area cannot clip it. It appears after a short hover delay.
  const LABEL_DELAY_MS = 500;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const labelTimer = useRef<number | null>(null);
  const [labelAnchor, setLabelAnchor] = useState<{ x: number; y: number } | null>(null);
  const cancelLabelTimer = () => {
    if (labelTimer.current !== null) {
      window.clearTimeout(labelTimer.current);
      labelTimer.current = null;
    }
  };
  const scheduleLabel = () => {
    cancelLabelTimer();
    labelTimer.current = window.setTimeout(() => {
      labelTimer.current = null;
      const element = buttonRef.current;
      if (!element) {
        return;
      }
      const rect = element.getBoundingClientRect();
      setLabelAnchor({ x: rect.left + rect.width / 2, y: rect.top });
    }, LABEL_DELAY_MS);
  };
  const hideLabel = () => {
    cancelLabelTimer();
    setLabelAnchor(null);
  };
  useEffect(
    () => () => {
      if (labelTimer.current !== null) {
        window.clearTimeout(labelTimer.current);
      }
    },
    [],
  );
  const working = avatarState === "working";
  const statusText =
    avatarState === "working"
      ? (bubbles.at(-1)?.text ?? "Thinking...")
      : avatarState === "blocked"
        ? "Needs a look"
        : "Ready";

  return (
    <div className="relative px-2 pt-1 pb-1" data-testid="leader-card">
      <button
        type="button"
        aria-label={`Open ${name}`}
        onClick={onOpen}
        ref={buttonRef}
        onPointerEnter={scheduleLabel}
        onPointerLeave={hideLabel}
        onFocus={scheduleLabel}
        onBlur={hideLabel}
        className="relative flex w-full cursor-pointer items-center justify-center rounded-2xl border border-transparent p-0.5 outline-none transition-colors hover:border-border/60 hover:bg-accent/40 focus-visible:ring-1 focus-visible:ring-ring"
      >
        <LeaderAvatar mascotId={mascotId} state={avatarState} size={AVATAR_SIZE_PX} />
      </button>
      <div
        aria-live="polite"
        className="pointer-events-none absolute left-1/2 top-full z-30 mt-1 flex -translate-x-1/2 flex-col items-center gap-1"
      >
        {bubbles.map((bubble) => (
          <span
            key={bubble.id}
            className="leader-bubble max-w-[220px] rounded-2xl rounded-tl-sm border border-border/60 bg-popover px-2.5 py-1 text-xs text-foreground shadow-md"
          >
            {bubble.text}
          </span>
        ))}
      </div>
      {labelAnchor
        ? createPortal(
            <span
              className="pointer-events-none fixed z-[1000] flex max-w-[180px] -translate-x-1/2 -translate-y-full flex-col items-center rounded-lg border border-border/60 bg-popover px-2.5 py-1 text-center shadow-md"
              style={{ left: labelAnchor.x, top: labelAnchor.y + 8 }}
            >
              <span className="truncate text-xs font-medium text-foreground">{name}</span>
              <span
                data-testid="leader-status"
                className={`truncate text-[10px] ${working ? "leader-shimmer-text" : "text-muted-foreground"}`}
              >
                {statusText}
              </span>
            </span>,
            document.body,
          )
        : null}
    </div>
  );
});
