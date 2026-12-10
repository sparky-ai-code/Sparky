import { scopedThreadKey } from "@sparky/client-runtime/environment";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@sparky/client-runtime/state/runtime";
import { useEffect } from "react";

import { newMessageId } from "~/lib/utils";
import { resolveQueuedTurnReadiness, useQueuedTurnStore } from "../queuedTurnStore";
import { useThreadShells } from "../state/entities";
import { threadEnvironment } from "../state/threads";
import { useAtomCommand } from "../state/use-atom-command";

/**
 * Global, so a queued message still goes out after the user has moved to
 * another thread. Mounted once beside the thread notification center.
 */
export function QueuedTurnDispatcher() {
  const shells = useThreadShells();
  const entriesByThreadKey = useQueuedTurnStore((state) => state.entriesByThreadKey);
  const startThreadTurn = useAtomCommand(threadEnvironment.startTurn, { reportFailure: false });

  useEffect(() => {
    const store = useQueuedTurnStore.getState();
    for (const entry of Object.values(entriesByThreadKey)) {
      if (entry.status !== "queued") continue;
      const shell = shells.find(
        (candidate) =>
          scopedThreadKey({ environmentId: candidate.environmentId, threadId: candidate.id }) ===
          entry.threadKey,
      );
      if (shell === undefined) continue;
      if (!entry.userReleased) {
        const readiness = resolveQueuedTurnReadiness(shell);
        if (readiness === "busy") continue;
        if (readiness === "failed") {
          // Hold rather than send on top of a broken turn. The user picks Send or Remove.
          store.update(entry.threadKey, {
            status: "held",
            failureMessage: "Not sent: the turn failed.",
          });
          continue;
        }
      }
      // Mark it before the request leaves, so a re-run of this effect cannot send it twice.
      store.update(entry.threadKey, { status: "dispatching", failureMessage: null });
      void startThreadTurn({
        environmentId: entry.environmentId,
        input: {
          threadId: entry.threadId,
          message: {
            messageId: newMessageId(),
            role: "user",
            text: entry.payload.text,
            attachments: entry.payload.attachments,
          },
          modelSelection: entry.payload.modelSelection,
          titleSeed: entry.payload.title,
          runtimeMode: entry.payload.runtimeMode,
          interactionMode: entry.payload.interactionMode,
          workspaceContext: entry.payload.workspaceContext,
          createdAt: new Date().toISOString(),
        },
      }).then((result) => {
        const current = useQueuedTurnStore.getState();
        if (result._tag !== "Failure") {
          current.remove(entry.threadKey);
          return;
        }
        if (isAtomCommandInterrupted(result)) {
          current.update(entry.threadKey, {
            status: "held",
            userReleased: false,
            failureMessage: "Not sent: the send was interrupted.",
          });
          return;
        }
        const error = squashAtomCommandFailure(result);
        current.update(entry.threadKey, {
          status: "held",
          userReleased: false,
          failureMessage: `Not sent: ${error instanceof Error ? error.message : "the send failed."}`,
        });
      }).catch((error: unknown) => {
        // Never leave the entry in "dispatching", or it would be stuck forever.
        useQueuedTurnStore.getState().update(entry.threadKey, {
          status: "held",
          userReleased: false,
          failureMessage: `Not sent: ${error instanceof Error ? error.message : "the send failed."}`,
        });
      });
    }
  }, [entriesByThreadKey, shells, startThreadTurn]);

  return null;
}
