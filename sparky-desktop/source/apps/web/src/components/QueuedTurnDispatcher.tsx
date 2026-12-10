import { scopedThreadKey } from "@sparky/client-runtime/environment";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@sparky/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@sparky/client-runtime/state/shell";
import type { ModelSelection } from "@sparky/contracts";
import { useEffect, useRef } from "react";

import { newMessageId } from "~/lib/utils";
import {
  type QueuedTurnEntry,
  resolveQueuedTurnReadiness,
  useQueuedTurnStore,
} from "../queuedTurnStore";
import { useThreadShells } from "../state/entities";
import { threadEnvironment } from "../state/threads";
import { useAtomCommand } from "../state/use-atom-command";

function isSameModelSelection(a: ModelSelection, b: ModelSelection): boolean {
  return (
    a.instanceId === b.instanceId &&
    a.model === b.model &&
    JSON.stringify(a.options ?? null) === JSON.stringify(b.options ?? null)
  );
}

function describeFailure(result: AtomCommandResult<unknown, unknown>): string {
  if (isAtomCommandInterrupted(result)) return "the request was interrupted.";
  const error = squashAtomCommandFailure(result);
  return error instanceof Error ? error.message : "the request failed.";
}

/**
 * Global, so a queued message still goes out after the user has moved to
 * another thread. Mounted once beside the thread notification center.
 */
export function QueuedTurnDispatcher() {
  const shells = useThreadShells();
  const entriesByThreadKey = useQueuedTurnStore((state) => state.entriesByThreadKey);
  const startThreadTurn = useAtomCommand(threadEnvironment.startTurn, { reportFailure: false });
  const updateThreadMetadata = useAtomCommand(threadEnvironment.updateMetadata, {
    reportFailure: false,
  });
  const setThreadRuntimeMode = useAtomCommand(threadEnvironment.setRuntimeMode, {
    reportFailure: false,
  });
  const setThreadInteractionMode = useAtomCommand(threadEnvironment.setInteractionMode, {
    reportFailure: false,
  });

  // The send closes over the latest command functions. The ref keeps the effect
  // from re-running just because those identities changed.
  const sendRef = useRef<(entry: QueuedTurnEntry, shell: EnvironmentThreadShell) => Promise<void>>(
    async () => {},
  );
  sendRef.current = async (entry, shell) => {
    const store = useQueuedTurnStore.getState();
    const hold = (reason: string) =>
      store.update(entry.threadKey, {
        status: "held",
        userReleased: false,
        failureMessage: `Not sent: ${reason}`,
      });
    try {
      // The server builds the turn from the thread's stored settings, so the model
      // and modes the message was composed with are saved first.
      if (!isSameModelSelection(entry.payload.modelSelection, shell.modelSelection)) {
        const result = await updateThreadMetadata({
          environmentId: entry.environmentId,
          input: { threadId: entry.threadId, modelSelection: entry.payload.modelSelection },
        });
        if (result._tag === "Failure") return hold(describeFailure(result));
      }
      if (entry.payload.runtimeMode !== shell.runtimeMode) {
        const result = await setThreadRuntimeMode({
          environmentId: entry.environmentId,
          input: {
            threadId: entry.threadId,
            runtimeMode: entry.payload.runtimeMode,
            createdAt: new Date().toISOString(),
          },
        });
        if (result._tag === "Failure") return hold(describeFailure(result));
      }
      if (entry.payload.interactionMode !== shell.interactionMode) {
        const result = await setThreadInteractionMode({
          environmentId: entry.environmentId,
          input: {
            threadId: entry.threadId,
            interactionMode: entry.payload.interactionMode,
            createdAt: new Date().toISOString(),
          },
        });
        if (result._tag === "Failure") return hold(describeFailure(result));
      }

      const result = await startThreadTurn({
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
      });
      if (result._tag === "Failure") return hold(describeFailure(result));
      useQueuedTurnStore.getState().remove(entry.threadKey);
    } catch (error: unknown) {
      // Never leave the entry in "dispatching", or it would be stuck forever.
      hold(error instanceof Error ? error.message : "the request failed.");
    }
  };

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
      void sendRef.current(entry, shell);
    }
  }, [entriesByThreadKey, shells]);

  return null;
}
