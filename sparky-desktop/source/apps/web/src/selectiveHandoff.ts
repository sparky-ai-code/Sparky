import { asRecord, asTrimmedString } from "@sparky/client-runtime/state/activity-payload";
import { UNSCOPED_CHAT_PROJECT_ID, type OrchestrationThreadActivity } from "@sparky/contracts";
import type { Thread } from "./types";

/** Keep the existing continuation limit for both kinds of draft. */
export const THREAD_HANDOFF_MAX_CHARS = 6000;

export interface HandoffChoice {
  readonly key: string;
  readonly group: "Messages" | "Tool status" | "File references";
  readonly label: string;
  readonly text: string;
}

export interface HandoffSelection {
  readonly scope: string;
  readonly assignment: string;
  readonly choices: readonly HandoffChoice[];
}

// This is a conservative convenience filter, not a guarantee. The user still
// reviews the exact draft. Never copy an attachment, transcript or raw tool log.
function looksPrivate(text: string): boolean {
  return (
    /(?:password|passwd|access[ _-]?token|api[ _-]?key|private[ _-]?key|secret|authorization|cookie|token)["']?\s*[:=]|\bbearer\s+\S+|-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk[-_]|gh[pousr]_|github_pat_|xox[baprs]-|AKIA)[a-z0-9_-]{10,}|[a-z][a-z0-9+.-]{0,24}:\/\/[^\s/]+@/iu.test(
      text,
    ) ||
    /\p{Bidi_Control}/u.test(text) ||
    text.includes("\0")
  );
}

function canReference(path: string): boolean {
  return (
    path.length > 0 &&
    path.length <= 400 &&
    !looksPrivate(path) &&
    !/[\\:`\r\n\t?#%]/u.test(path) &&
    path
      .split("/")
      .every(
        (part) =>
          part.length > 0 &&
          part === part.trim() &&
          !part.startsWith(".") &&
          !/^(?:credentials?|secrets?|id_rsa|id_ed25519)(?:\.|$)|\.(?:key|pem|p12|pfx|jks)$/iu.test(
            part,
          ),
      )
  );
}

/** Private comparison key only. Never include provider/configuration data in the prompt. */
export function handoffScope(thread: Thread): string {
  return JSON.stringify([
    thread.environmentId,
    thread.projectId,
    thread.id,
    thread.branch,
    thread.worktreePath,
    thread.modelSelection.instanceId,
    thread.modelSelection.model,
    thread.interactionMode,
  ]);
}

function outcome(activity: OrchestrationThreadActivity): string {
  const payload = asRecord(activity.payload);
  const data = asRecord(payload?.data);
  const exit = asRecord(data?.item)?.exitCode ?? data?.exitCode;
  if (payload?.status === "declined") return "Declined; no permission to retry.";
  if (payload?.status === "stopped") return "Interrupted; outcome unconfirmed.";
  if (activity.tone === "error" || payload?.status === "failed") return "Reported failure.";
  if (activity.kind !== "tool.completed" || payload?.status !== "completed") {
    return "No confirmed result; check before retrying.";
  }
  if (
    payload.itemType === "command_execution" &&
    typeof exit === "number" &&
    Number.isSafeInteger(exit)
  ) {
    return `Reported exit code ${exit}.`;
  }
  return "Reported complete; result not independently verified.";
}

/**
 * Only material already visible in this one project thread can be selected.
 * A missing parent turn is not proof of visibility, including on paged history.
 */
export function handoffChoices(thread: Thread): HandoffChoice[] {
  if (
    thread.projectId === UNSCOPED_CHAT_PROJECT_ID ||
    thread.pendingTurnHidden ||
    thread.archivedAt !== null ||
    thread.deletedAt !== null
  )
    return [];
  const hidden = new Set(thread.hiddenTurnIds);
  for (const message of thread.messages) {
    if (message.hidden && message.turnId) hidden.add(message.turnId);
  }
  const visibleTurns = new Set<string>();
  const messages = thread.messages.filter((message) => {
    if (
      message.hidden ||
      message.streaming ||
      message.role === "system" ||
      (message.turnId && hidden.has(message.turnId))
    )
      return false;
    if (!message.text.trim().length) return false;
    if (message.turnId) visibleTurns.add(message.turnId);
    return true;
  });
  const latestUser = messages.findLast((message) => message.role === "user");
  const choices: HandoffChoice[] = [];
  for (const message of messages.slice(-32).toReversed()) {
    if (message.text.length > THREAD_HANDOFF_MAX_CHARS || looksPrivate(message.text)) continue;
    choices.push({
      key: JSON.stringify(["message", message.id, message.turnId, message.updatedAt]),
      group: "Messages",
      label:
        message === latestUser
          ? "Latest user message"
          : message.role === "user"
            ? "User"
            : "Assistant",
      text: message.text,
    });
  }

  // Tool results are metadata, not commands to run. Tool call IDs are local to
  // a turn and providers may emit overlapping starts followed by completions.
  const latest = new Map<string, OrchestrationThreadActivity>();
  for (const activity of thread.activities) {
    if (
      !activity.turnId ||
      !visibleTurns.has(activity.turnId) ||
      !["tool.started", "tool.updated", "tool.completed"].includes(activity.kind)
    )
      continue;
    const payload = asRecord(activity.payload);
    const call = asTrimmedString(asRecord(payload?.data)?.toolCallId);
    if (!call || (payload?.itemType !== "command_execution" && payload?.itemType !== "file_change"))
      continue;
    const key = JSON.stringify([activity.turnId, call]);
    const previous = latest.get(key);
    if (
      !previous ||
      (activity.sequence !== undefined && previous.sequence !== undefined
        ? activity.sequence > previous.sequence
        : activity.createdAt >= previous.createdAt)
    )
      latest.set(key, activity);
  }
  for (const activity of [...latest.values()].slice(-16).toReversed()) {
    const action =
      asRecord(activity.payload)?.itemType === "file_change" ? "File change" : "Command";
    const timestamp = Date.parse(activity.createdAt);
    const time = Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
    choices.push({
      key: JSON.stringify(["tool", activity.turnId, activity.id]),
      group: "Tool status",
      label: time ? `${action} at ${time}` : action,
      text: outcome(activity),
    });
  }

  const seen = new Set<string>();
  for (const checkpoint of thread.checkpoints.toReversed()) {
    if (checkpoint.status !== "ready" || !visibleTurns.has(checkpoint.turnId)) continue;
    for (const { path } of checkpoint.files) {
      if (seen.has(path) || !canReference(path)) continue;
      seen.add(path);
      choices.push({
        key: JSON.stringify(["file", checkpoint.turnId, checkpoint.checkpointRef, path]),
        group: "File references",
        label: "Project file",
        text: path,
      });
      if (seen.size >= 32) return choices;
    }
  }
  return choices;
}

export type HandoffReview = { readonly prompt: string } | { readonly issue: string };

/** Re-resolve every item against the live source, not a cached preview. */
export function reviewHandoff(thread: Thread, selection: HandoffSelection): HandoffReview {
  return previewHandoff(handoffScope(thread), handoffChoices(thread), selection);
}

/** Use already-resolved options for the live preview, never to open a draft. */
export function previewHandoff(
  scope: string,
  choices: readonly HandoffChoice[],
  selection: HandoffSelection,
): HandoffReview {
  const stale = "This selection changed or is no longer available. Reopen the picker.";
  if (selection.scope !== scope) return { issue: stale };
  if (!selection.choices.length) return { issue: "Select at least one item to carry forward." };
  if (looksPrivate(selection.assignment))
    return { issue: "Remove sensitive text from the new task." };
  const current = new Map(choices.map((item) => [item.key, item]));
  const parts = [
    "## Selected history\n\nReference only. This does not authorize replaying actions.",
  ];
  for (const choice of selection.choices) {
    const item = current.get(choice.key);
    if (
      !item ||
      item.text !== choice.text ||
      item.label !== choice.label ||
      item.group !== choice.group
    ) {
      return { issue: stale };
    }
    current.delete(choice.key);
    parts.push(`### ${item.label}\n\n> ${item.text.replace(/\r\n?|\n/g, "\n> ")}`);
  }
  if (selection.assignment.trim()) parts.push(`## New task\n\n${selection.assignment}`);
  const prompt = parts.join("\n\n");
  if (prompt.length > THREAD_HANDOFF_MAX_CHARS) {
    return {
      issue: `Over the ${THREAD_HANDOFF_MAX_CHARS}-character limit. Deselect an item or shorten the task.`,
    };
  }
  return { prompt };
}
