import { useCallback, useEffect, useMemo, useState } from "react";

import { usePrimaryEnvironmentId } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { toastManager } from "../ui/toast";
import { draftToSend, mergeGroupEvents, type GroupChatEvent } from "./commanderGroupChat.logic";

const NO_EVENTS: readonly GroupChatEvent[] = [];

/**
 * Transcript and live events for one group. History is read once when the group
 * opens. Pushed events for every group arrive on one stream and are filtered
 * here by group id. Events are merged by id, so a message that arrives both ways
 * shows once.
 */
export function useCommanderGroupEvents(groupId: string): {
  readonly events: readonly GroupChatEvent[];
  /** Sends the text to the group. Resolves true when the server stored it. Null until connected. */
  readonly send: ((text: string) => Promise<boolean>) | null;
} {
  const environmentId = usePrimaryEnvironmentId();
  const live = useEnvironmentQuery(
    environmentId === null
      ? null
      : serverEnvironment.commanderGroupEvents({ environmentId, input: {} }),
  );
  const listMessages = useAtomCommand(serverEnvironment.commanderGroupListMessages);
  const sendMessage = useAtomCommand(serverEnvironment.commanderGroupSendMessage);

  // History and sent messages, tagged with the group and environment they belong to.
  const [stored, setStored] = useState<{
    readonly key: string;
    readonly events: readonly GroupChatEvent[];
  } | null>(null);
  const key = `${environmentId ?? ""}:${groupId}`;
  const storedEvents = stored?.key === key ? stored.events : NO_EVENTS;

  const remember = useCallback(
    (incoming: readonly GroupChatEvent[]) =>
      setStored((prev) => ({
        key,
        events: mergeGroupEvents(groupId, prev?.key === key ? prev.events : NO_EVENTS, incoming),
      })),
    [groupId, key],
  );

  useEffect(() => {
    if (environmentId === null) return;
    let cancelled = false;
    // No cursor: read the transcript from the start.
    void listMessages({ environmentId, input: { groupId } }).then((result) => {
      if (!cancelled && result._tag === "Success") remember(result.value.events);
    });
    return () => {
      cancelled = true;
    };
  }, [environmentId, groupId, listMessages, remember]);

  const events = useMemo(
    () => mergeGroupEvents(groupId, storedEvents, live.data ?? NO_EVENTS),
    [groupId, live.data, storedEvents],
  );

  const send = useMemo(() => {
    if (environmentId === null) return null;
    return async (text: string): Promise<boolean> => {
      const trimmed = draftToSend(text);
      if (trimmed === null) return false;
      const result = await sendMessage({ environmentId, input: { groupId, text: trimmed } });
      if (result._tag !== "Success") {
        toastManager.add({ type: "error", title: "Message not sent" });
        return false;
      }
      remember([result.value]);
      return true;
    };
  }, [environmentId, groupId, remember, sendMessage]);

  return { events, send };
}
