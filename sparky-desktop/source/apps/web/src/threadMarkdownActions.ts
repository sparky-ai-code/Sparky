import type { OrchestrationMessage, ScopedThreadRef } from "@sparky/contracts";
import { scopedThreadKey } from "@sparky/client-runtime/environment";
import { runAtomCommand } from "@sparky/client-runtime/state/runtime";

import { appAtomRegistry } from "./rpc/atomRegistry";
import { readThreadDetail } from "./state/entities";
import { loadOlderThreadMessages } from "./state/threadMessagePages";
import { readLocalApi } from "./localApi";
import { stackedThreadToast, toastManager } from "./components/ui/toast";
import { buildThreadMarkdown, threadMarkdownFileName } from "./threadMarkdownExport";

/**
 * Returns every message of the thread, oldest first. The thread state holds only the newest window
 * of a long thread, so older pages are fetched until the start of the thread is reached. Throws
 * when a page fails, so an export never reports a partial transcript as complete.
 */
async function loadAllThreadMessages(
  threadRef: ScopedThreadRef,
  windowMessages: ReadonlyArray<OrchestrationMessage>,
): Promise<ReadonlyArray<OrchestrationMessage>> {
  const known = new Set(windowMessages.map((message) => message.id));
  let older: ReadonlyArray<OrchestrationMessage> = [];
  let oldest: OrchestrationMessage | undefined = windowMessages[0];
  while (oldest !== undefined) {
    const result = await runAtomCommand(
      appAtomRegistry,
      loadOlderThreadMessages,
      {
        environmentId: threadRef.environmentId,
        input: { threadId: threadRef.threadId, beforeMessageId: oldest.id },
      },
      { label: "thread export", reportFailure: false },
    );
    if (result._tag !== "Success") {
      throw new Error("Could not load the full thread history for export.");
    }
    const fresh = result.value.messages.filter((message) => !known.has(message.id));
    if (fresh.length === 0 && result.value.hasOlderMessages) {
      throw new Error("Could not load the full thread history for export.");
    }
    for (const message of fresh) known.add(message.id);
    older = [...fresh, ...older];
    if (!result.value.hasOlderMessages) break;
    oldest = fresh[0];
  }
  return [...older, ...windowMessages];
}

/**
 * Threads whose user message is still optimistic, i.e. sent from the composer but not yet
 * acknowledged by the server. The server transcript cannot include those messages, so every export
 * entry point (header, command palette, sidebar) refuses to run for them.
 */
const threadsWithPendingUserMessage = new Set<string>();

/** Records whether a thread has an unacknowledged user message. Called by the chat view. */
export function setThreadPendingUserMessage(threadRef: ScopedThreadRef, pending: boolean): void {
  const key = scopedThreadKey(threadRef);
  if (pending) {
    threadsWithPendingUserMessage.add(key);
  } else {
    threadsWithPendingUserMessage.delete(key);
  }
}

function hasPendingUserMessageForExport(threadRef: ScopedThreadRef): boolean {
  return threadsWithPendingUserMessage.has(scopedThreadKey(threadRef));
}

/** Serializes a thread's full transcript. Returns null when the thread detail is not loaded. */
async function readThreadMarkdown(
  threadRef: ScopedThreadRef,
): Promise<{ markdown: string; fileName: string } | null> {
  const thread = readThreadDetail(threadRef);
  if (!thread) return null;
  const newestMessageId = thread.messages.at(-1)?.id;
  const messages = await loadAllThreadMessages(threadRef, thread.messages);
  // A checkpoint revert can remove the cursor mid-export. The server then answers with an empty,
  // terminal page, which looks like the start of history. Reverts remove the newest messages, so
  // if the newest message captured at the start is gone, the transcript is stale and must not be
  // reported as complete.
  const current = readThreadDetail(threadRef);
  if (
    !current ||
    (newestMessageId !== undefined && !current.messages.some((m) => m.id === newestMessageId))
  ) {
    throw new Error("The thread changed while its history was loading. Try the export again.");
  }
  return {
    markdown: buildThreadMarkdown({
      title: thread.title,
      model: thread.modelSelection.model,
      branch: thread.branch,
      messages,
      activities: thread.activities,
      proposedPlans: thread.proposedPlans,
    }),
    fileName: threadMarkdownFileName(thread.title),
  };
}

function showExportError(description: string) {
  toastManager.add(
    stackedThreadToast({
      type: "error",
      title: "Couldn't export thread",
      description,
    }),
  );
}

async function exportThreadOrReport(
  threadRef: ScopedThreadRef,
): Promise<{ markdown: string; fileName: string } | null> {
  if (hasPendingUserMessageForExport(threadRef)) {
    showExportError("Wait for the message to be sent, then export the thread again.");
    return null;
  }
  try {
    const exported = await readThreadMarkdown(threadRef);
    if (exported) return exported;
    showExportError("Open the thread once so its messages are loaded, then try again.");
  } catch (error) {
    showExportError(error instanceof Error ? error.message : "Could not load the thread history.");
  }
  return null;
}

export async function copyThreadMarkdown(threadRef: ScopedThreadRef): Promise<void> {
  const exported = await exportThreadOrReport(threadRef);
  if (!exported) return;
  try {
    await navigator.clipboard.writeText(exported.markdown);
    toastManager.add(
      stackedThreadToast({
        type: "success",
        title: "Copied thread as Markdown",
      }),
    );
  } catch (error) {
    showExportError(error instanceof Error ? error.message : "Clipboard is unavailable.");
  }
}

export async function saveThreadMarkdown(threadRef: ScopedThreadRef): Promise<void> {
  const exported = await exportThreadOrReport(threadRef);
  if (!exported) return;
  const api = readLocalApi();
  if (!api) {
    showExportError("Local API is unavailable.");
    return;
  }
  try {
    const saved = await api.dialogs.saveTextFile({
      defaultFileName: exported.fileName,
      contents: exported.markdown,
    });
    if (saved) {
      toastManager.add(
        stackedThreadToast({
          type: "success",
          title: "Saved thread as Markdown",
        }),
      );
    }
  } catch (error) {
    showExportError(error instanceof Error ? error.message : "Could not save the file.");
  }
}
