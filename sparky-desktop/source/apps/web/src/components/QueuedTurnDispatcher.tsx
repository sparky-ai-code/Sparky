import { scopedThreadKey } from "@sparky/client-runtime/environment";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@sparky/client-runtime/state/runtime";
import type { CommandId } from "@sparky/contracts";
import { useEffect, useRef } from "react";

import { newCommandId } from "../lib/utils";
import {
  type QueuedTurnEntry,
  resolveQueuedTurnReadiness,
  useQueuedTurnStore,
} from "../queuedTurnStore";
import { useThreadShells } from "../state/entities";
import { threadEnvironment } from "../state/threads";
import { useAtomCommand } from "../state/use-atom-command";

function describeFailure(result: AtomCommandResult<unknown, unknown>): string {
  if (result._tag !== "Failure") return "the request failed.";
  if (isAtomCommandInterrupted(result)) return "the request was interrupted.";
  const error = squashAtomCommandFailure(result);
  return error instanceof Error ? error.message : "the request failed.";
}

/**
 * True when the server may already have accepted the command, so a resend must
 * reuse its id. A transport loss, an interrupt or a defect is ambiguous. A
 * tagged error from the server is a definitive rejection.
 */
function isAmbiguousDispatchFailure(result: AtomCommandResult<unknown, unknown>): boolean {
  if (result._tag !== "Failure") return false;
  if (isAtomCommandInterrupted(result)) return true;
  const error: unknown = squashAtomCommandFailure(result);
  if (typeof error !== "object" || error === null || !("_tag" in error)) return true;
  return error._tag === "EnvironmentRpcUnavailableError";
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
  const sendRef = useRef<(entry: QueuedTurnEntry, commandId: CommandId) => Promise<void>>(
    async () => {},
  );
  sendRef.current = async (entry, commandId) => {
    const hold = (reason: string, patch: { readonly commandId?: CommandId | null } = {}) =>
      useQueuedTurnStore.getState().update(entry.threadKey, {
        status: "held",
        userReleased: false,
        failureMessage: `Not sent: ${reason}`,
        ...patch,
      });
    try {
      // The server builds the turn from the thread's stored settings. The shell
      // snapshot can be stale, so the model and modes are always written.
      const modelResult = await updateThreadMetadata({
        environmentId: entry.environmentId,
        input: { threadId: entry.threadId, modelSelection: entry.payload.modelSelection },
      });
      if (modelResult._tag === "Failure") return hold(describeFailure(modelResult));
      const runtimeResult = await setThreadRuntimeMode({
        environmentId: entry.environmentId,
        input: {
          threadId: entry.threadId,
          runtimeMode: entry.payload.runtimeMode,
          createdAt: new Date().toISOString(),
        },
      });
      if (runtimeResult._tag === "Failure") return hold(describeFailure(runtimeResult));
      const interactionResult = await setThreadInteractionMode({
        environmentId: entry.environmentId,
        input: {
          threadId: entry.threadId,
          interactionMode: entry.payload.interactionMode,
          createdAt: new Date().toISOString(),
        },
      });
      if (interactionResult._tag === "Failure") {
        return hold(describeFailure(interactionResult));
      }

      // The same command id is reused on every Send of this message, so a request
      // that reached the server before a dropped connection is deduplicated.
      const result = await startThreadTurn({
        environmentId: entry.environmentId,
        input: {
          commandId,
          threadId: entry.threadId,
          message: {
            messageId: entry.payload.messageId,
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
      if (result._tag === "Failure") {
        // A definitive rejection gets a fresh id on the next Send, because the
        // server keeps rejected command ids and would refuse a retry forever.
        return hold(describeFailure(result), {
          commandId: isAmbiguousDispatchFailure(result) ? commandId : null,
        });
      }
      useQueuedTurnStore.getState().remove(entry.threadKey);
    } catch (error: unknown) {
      // Never leave the entry in "dispatching", or it would be stuck forever.
      // The request may have landed, so the command id is kept.
      hold(error instanceof Error ? error.message : "the request failed.", { commandId });
    }
  };

  useEffect(() => {
    const store = useQueuedTurnStore.getState();
    // Read the live entries, not the render snapshot: an Edit may have claimed
    // one since this effect was scheduled.
    for (const entry of Object.values(store.entriesByThreadKey)) {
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
      // The command id is persisted with the mark. A reload mid-send then holds the
      // message with the same id, instead of minting one that could send it again.
      const commandId = entry.commandId ?? newCommandId();
      store.update(entry.threadKey, { status: "dispatching", failureMessage: null, commandId });
      void sendRef.current(entry, commandId);
    }
  }, [entriesByThreadKey, shells]);

  return null;
}
