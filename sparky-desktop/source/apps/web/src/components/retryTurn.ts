import type {
  ChatAttachment,
  OrchestrationLatestTurn,
  OrchestrationMessage,
  OrchestrationSession,
  TurnId,
} from "@sparky/contracts";

/** Window event fired by the `thread.retry` keybinding and the "Retry last turn" palette action. */
export const RETRY_LAST_TURN_EVENT = "sparky:retry-last-turn";

export function dispatchRetryLastTurn(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(RETRY_LAST_TURN_EVENT));
}

export function subscribeRetryLastTurn(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(RETRY_LAST_TURN_EVENT, listener);
  return () => window.removeEventListener(RETRY_LAST_TURN_EVENT, listener);
}

export interface RetryableTurn {
  readonly turnId: TurnId;
  readonly text: string;
  readonly attachments: ReadonlyArray<ChatAttachment>;
}

type RetryCandidateMessage = Pick<
  OrchestrationMessage,
  "role" | "turnId" | "text" | "attachments" | "hidden"
>;

/**
 * The user message that produced the latest turn, when that turn failed.
 *
 * `messages` must include hidden Commander messages. If any message carries the
 * failed turn's id, the turn's own user message is the only candidate, and a
 * hidden one means there is nothing to retry. Only when no message carries the
 * id does this fall back to the most recent visible user message.
 */
export function findRetryableTurn(input: {
  latestTurn: Pick<OrchestrationLatestTurn, "turnId" | "state"> | null;
  messages: ReadonlyArray<RetryCandidateMessage>;
}): RetryableTurn | null {
  const { latestTurn } = input;
  if (latestTurn === null || latestTurn.state !== "error") return null;

  const turnMessages = input.messages.filter((message) => message.turnId === latestTurn.turnId);
  let source: RetryCandidateMessage | null = null;
  if (turnMessages.length > 0) {
    for (const message of turnMessages) {
      if (message.role === "user") source = message;
    }
    if (source === null || source.hidden === true) return null;
  } else {
    for (const message of input.messages) {
      if (message.role === "user" && message.hidden !== true) source = message;
    }
  }
  if (source === null) return null;
  return {
    turnId: latestTurn.turnId,
    text: source.text,
    attachments: source.attachments ?? [],
  };
}

/**
 * Retry is offered only for a failed latest turn, while the thread is idle and
 * nothing is waiting on an approval or user input. A retry already in flight
 * is tracked by the caller, not here.
 */
export function canRetryLastTurn(input: {
  retryableTurn: RetryableTurn | null;
  sessionStatus: OrchestrationSession["status"] | null;
  isWorking: boolean;
  hasPendingApproval: boolean;
  hasPendingUserInput: boolean;
}): boolean {
  if (input.retryableTurn === null || input.isWorking) return false;
  if (input.hasPendingApproval || input.hasPendingUserInput) return false;
  return input.sessionStatus !== "running" && input.sessionStatus !== "starting";
}

export interface RetryUploadAttachment {
  readonly type: "image";
  readonly name: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly dataUrl: string;
}

/**
 * Re-reads every image of the failed message so it can be uploaded again.
 * Images that cannot be fetched are dropped and counted, so the caller can
 * retry with text only and tell the user.
 */
export async function rebuildRetryAttachments(input: {
  attachments: ReadonlyArray<ChatAttachment>;
  resolveUrl: (attachmentId: string) => string | undefined;
  readDataUrl: (url: string) => Promise<string>;
}): Promise<{ uploads: RetryUploadAttachment[]; droppedCount: number }> {
  const results = await Promise.all(
    input.attachments.map(async (attachment) => {
      try {
        const url = input.resolveUrl(attachment.id);
        if (url === undefined) return null;
        const dataUrl = await input.readDataUrl(url);
        const upload: RetryUploadAttachment = {
          type: "image",
          name: attachment.name,
          mimeType: attachment.mimeType,
          sizeBytes: attachment.sizeBytes,
          dataUrl,
        };
        return upload;
      } catch {
        return null;
      }
    }),
  );
  const uploads = results.filter((upload): upload is RetryUploadAttachment => upload !== null);
  return { uploads, droppedCount: results.length - uploads.length };
}
