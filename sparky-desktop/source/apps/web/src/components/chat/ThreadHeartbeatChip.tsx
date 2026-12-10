import type { EnvironmentId, ThreadId } from "@sparky/contracts";
import { XIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { useThreadHeartbeat } from "~/hooks/useThreadHeartbeat";
import { heartbeatChipLabel } from "./threadHeartbeatLabel";

/** Re-renders the countdown this often while a heartbeat is shown. */
const COUNTDOWN_TICK_MS = 15_000;

/** Shows the thread's active heartbeat, if it has one, with a control to clear it. */
export function ThreadHeartbeatChip({
  environmentId,
  threadId,
}: {
  readonly environmentId: EnvironmentId | undefined;
  readonly threadId: ThreadId;
}) {
  const { heartbeat, clear } = useThreadHeartbeat(environmentId, threadId);
  const [, setTick] = useState(0);

  useEffect(() => {
    if (heartbeat === null) return;
    const timer = setInterval(() => setTick((tick) => tick + 1), COUNTDOWN_TICK_MS);
    return () => clearInterval(timer);
  }, [heartbeat]);

  if (heartbeat === null) return null;

  return (
    <div
      data-thread-heartbeat-chip
      title={heartbeat.prompt}
      className="flex min-w-0 max-w-56 shrink items-center gap-1 rounded-full border border-border bg-muted/40 py-0.5 pr-1 pl-2.5 text-xs text-muted-foreground"
    >
      <span className="truncate">{heartbeatChipLabel(heartbeat, Date.now())}</span>
      <button
        type="button"
        aria-label="Clear heartbeat"
        title="Clear heartbeat"
        onClick={() => void clear()}
        className="shrink-0 rounded-full p-0.5 hover:bg-accent hover:text-foreground"
      >
        <XIcon className="size-3" />
      </button>
    </div>
  );
}
