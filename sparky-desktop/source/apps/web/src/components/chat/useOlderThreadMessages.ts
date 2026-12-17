import type { EnvironmentId, OrchestrationMessage, ThreadId } from "@sparky/contracts";
import { useCallback, useMemo, useRef, useState } from "react";

import { loadOlderThreadMessages } from "~/state/threadMessagePages";
import { useAtomCommand } from "~/state/use-atom-command";

const EMPTY_MESSAGES: ReadonlyArray<OrchestrationMessage> = [];

// An older-page snapshot stays immutable while the live window streams.
const olderMessageProjections = new WeakMap<
  ReadonlyArray<OrchestrationMessage>,
  {
    readonly windowIds: ReadonlyArray<OrchestrationMessage["id"]>;
    readonly fresh: ReadonlyArray<OrchestrationMessage>;
  }
>();

interface OlderMessagesState {
  readonly threadKey: string;
  /** Messages older than the live window, oldest first. */
  readonly messages: ReadonlyArray<OrchestrationMessage>;
  readonly hasOlderMessages: boolean;
}

/**
 * Prepends `older` to `window`, skipping any message the window already has.
 * Returns `window` unchanged when there is nothing older to show.
 */
export function prependOlderMessages(
  older: ReadonlyArray<OrchestrationMessage>,
  window: ReadonlyArray<OrchestrationMessage>,
): ReadonlyArray<OrchestrationMessage> {
  if (older.length === 0) {
    return window;
  }
  // A stream can replace live message objects many times without changing IDs.
  // The filtered older rows are reusable, but the live objects must stay fresh.
  const cacheable = older.length >= 512 && older.length >= window.length * 4;
  const previous = cacheable ? olderMessageProjections.get(older) : undefined;
  if (
    previous !== undefined &&
    previous.windowIds.length === window.length &&
    window.every((message, index) => message.id === previous.windowIds[index])
  ) {
    return previous.fresh.length === 0 ? window : previous.fresh.concat(window);
  }
  const windowIds = window.map((message) => message.id);
  const known = new Set(windowIds);
  const fresh = older.filter((message) => !known.has(message.id));
  if (cacheable) olderMessageProjections.set(older, {
    windowIds,
    fresh: fresh.length === older.length ? older : fresh,
  });
  return fresh.length === 0 ? window : fresh.concat(window);
}

/**
 * Pages older messages of a long thread into view as the user scrolls up.
 * The live window (newest messages) stays owned by the thread state; this hook
 * only keeps the older pages that were fetched on demand for the current thread.
 */
export function useOlderThreadMessages(input: {
  readonly thread: { readonly environmentId: EnvironmentId; readonly threadId: ThreadId } | null;
  readonly windowMessages: ReadonlyArray<OrchestrationMessage> | null;
}) {
  const { thread, windowMessages } = input;
  const threadKey = thread ? `${thread.environmentId}:${thread.threadId}` : null;
  const [paging, setPaging] = useState<OlderMessagesState | null>(null);
  const current = paging !== null && paging.threadKey === threadKey ? paging : null;
  const olderMessages = current?.messages ?? EMPTY_MESSAGES;
  const hasOlderMessages = current?.hasOlderMessages ?? true;
  const loadOlder = useAtomCommand(loadOlderThreadMessages, { reportFailure: false });
  const inFlight = useRef(false);

  const loadOlderMessages = useCallback(() => {
    if (thread === null || threadKey === null || inFlight.current || !hasOlderMessages) {
      return;
    }
    const oldest = olderMessages[0] ?? windowMessages?.[0];
    if (oldest === undefined) {
      return;
    }
    inFlight.current = true;
    void loadOlder({
      environmentId: thread.environmentId,
      input: { threadId: thread.threadId, beforeMessageId: oldest.id },
    }).then((result) => {
      inFlight.current = false;
      if (result._tag !== "Success") {
        return;
      }
      setPaging((previous) => {
        const base = previous?.threadKey === threadKey ? previous.messages : EMPTY_MESSAGES;
        const known = new Set(base.map((message) => message.id));
        const fresh = result.value.messages.filter((message) => !known.has(message.id));
        return {
          threadKey,
          messages: [...fresh, ...base],
          hasOlderMessages: result.value.hasOlderMessages,
        };
      });
    });
  }, [hasOlderMessages, loadOlder, olderMessages, thread, threadKey, windowMessages]);

  return useMemo(
    () => ({ olderMessages, hasOlderMessages, loadOlderMessages }),
    [hasOlderMessages, loadOlderMessages, olderMessages],
  );
}
