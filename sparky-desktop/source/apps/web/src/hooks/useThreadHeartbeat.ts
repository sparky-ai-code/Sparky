import { useCallback, useEffect, useRef } from "react";
import type { EnvironmentId, ThreadId } from "@sparky/contracts";
import { AsyncResult } from "effect/unstable/reactivity";

import { toastManager } from "../components/ui/toast";
import { useEnvironmentQuery } from "../state/query";
import { serverEnvironment } from "../state/server";
import { useAtomCommand } from "../state/use-atom-command";

/** How often the chip re-reads the heartbeat. Agents can schedule one at any time. */
const HEARTBEAT_REFRESH_MS = 30_000;

/** The thread's active heartbeat, refreshed on an interval and after clearing it. */
export function useThreadHeartbeat(environmentId: EnvironmentId | undefined, threadId: ThreadId) {
  const query = useEnvironmentQuery(
    environmentId === undefined
      ? null
      : serverEnvironment.threadHeartbeatList({ environmentId, input: { threadId } }),
  );
  const clearCommand = useAtomCommand(serverEnvironment.threadHeartbeatClear);

  const refreshRef = useRef(query.refresh);
  refreshRef.current = query.refresh;

  useEffect(() => {
    if (environmentId === undefined) return;
    const timer = setInterval(() => refreshRef.current(), HEARTBEAT_REFRESH_MS);
    return () => clearInterval(timer);
  }, [environmentId, threadId]);

  const clear = useCallback(async () => {
    if (environmentId === undefined) return;
    // Captured before the await, so a switch to another thread refreshes this thread, not the new one.
    const refresh = query.refresh;
    const result = await clearCommand({ environmentId, input: { threadId } });
    if (AsyncResult.isFailure(result)) {
      // The default reporter only logs, so the user would otherwise see nothing.
      toastManager.add({ type: "error", title: "Could not clear the heartbeat" });
      return;
    }
    refresh();
  }, [clearCommand, environmentId, query.refresh, threadId]);

  return {
    heartbeat: query.data?.heartbeat ?? null,
    clear,
  };
}
