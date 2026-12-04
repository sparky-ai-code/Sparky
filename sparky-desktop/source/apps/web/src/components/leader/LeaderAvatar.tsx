import { memo, useEffect, useMemo, useRef } from "react";
import { mountAvatar, type MountedAvatar } from "open-bot-avatar/dom";

import { type LeaderAvatarState } from "./leaderModel";
import { resolveLeaderMascot } from "./mascots";

interface LeaderAvatarProps {
  readonly mascotId: string;
  readonly state: LeaderAvatarState;
  readonly size: number;
  /** Render one static pose with no animation, for pickers and lists. */
  readonly still?: boolean;
}

/**
 * Animated mascot for the leader. The renderer owns the animation; this
 * component only mounts it once per mascot and pushes state changes into it.
 */
export const LeaderAvatar = memo(function LeaderAvatar({
  mascotId,
  state,
  size,
  still = false,
}: LeaderAvatarProps) {
  const host = useRef<HTMLDivElement>(null);
  const avatar = useRef<MountedAvatar | null>(null);
  const mascot = useMemo(() => resolveLeaderMascot(mascotId), [mascotId]);
  // Read once per mount; later state changes go through the update effect below.
  const initialState = useRef(state);

  useEffect(() => {
    if (!host.current) {
      return;
    }
    const mounted = mountAvatar(host.current, {
      definition: mascot.definition,
      color: mascot.color,
      state: initialState.current,
      followPointer: !still,
      still,
      label: mascot.name,
    });
    avatar.current = mounted;
    return () => {
      mounted.destroy();
      avatar.current = null;
    };
  }, [mascot, still]);

  useEffect(() => {
    avatar.current?.update({ state });
  }, [state]);

  // Each drawing sits off-center in its 0..100 box, so shift it by the gap
  // between its measured center and the box center.
  const center = mascot.center ?? { x: 50, y: 50 };
  const shiftX = ((50 - center.x) / 100) * size;
  const shiftY = ((50 - center.y) / 100) * size;

  return (
    <div
      ref={host}
      data-testid="leader-avatar"
      data-state={state}
      className="shrink-0"
      style={{
        width: size,
        height: size,
        transform: `translate(${shiftX}px, ${shiftY}px)`,
      }}
    />
  );
});
