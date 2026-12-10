import type { ScopedThreadRef } from "@sparky/contracts";

import { readThreadDetail } from "./state/entities";
import { readLocalApi } from "./localApi";
import { stackedThreadToast, toastManager } from "./components/ui/toast";
import { buildThreadMarkdown, threadMarkdownFileName } from "./threadMarkdownExport";

/** Serializes a thread's current transcript. Returns null when the thread detail is not loaded. */
function readThreadMarkdown(
  threadRef: ScopedThreadRef,
): { markdown: string; fileName: string } | null {
  const thread = readThreadDetail(threadRef);
  if (!thread) return null;
  return {
    markdown: buildThreadMarkdown({
      title: thread.title,
      model: thread.modelSelection.model,
      branch: thread.branch,
      messages: thread.messages,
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

export async function copyThreadMarkdown(threadRef: ScopedThreadRef): Promise<void> {
  const exported = readThreadMarkdown(threadRef);
  if (!exported) {
    showExportError("Open the thread once so its messages are loaded, then try again.");
    return;
  }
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
  const exported = readThreadMarkdown(threadRef);
  if (!exported) {
    showExportError("Open the thread once so its messages are loaded, then try again.");
    return;
  }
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
