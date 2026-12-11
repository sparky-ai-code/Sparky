import type {
  ChatAttachment,
  OrchestrationLatestTurn,
  OrchestrationMessage,
  OrchestrationSession,
  TurnId,
} from "@sparky/contracts";

/** Window event fired by the `thread.retry` keybinding and the "Retry last turn" palette action. */
export const RETRY_LAST_TURN_EVENT = "sparky:retry-last-turn";

export interface RetryLastTurnDetail {
  readonly threadId: string;
}

/**
 * Asks the chat pane showing `threadId` to retry its last turn. Every mounted
 * pane receives the event, so the target id keeps a split view from retrying
 * both threads at once.
 */
export function dispatchRetryLastTurn(threadId: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<RetryLastTurnDetail>(RETRY_LAST_TURN_EVENT, { detail: { threadId } }),
  );
}

/** Calls `listener` only for retry events that target `threadId`. */
export function subscribeRetryLastTurn(
  threadId: string | null,
  listener: () => void,
): () => void {
  if (typeof window === "undefined" || threadId === null) return () => {};
  const handleEvent = (event: Event) => {
    const detail = (event as CustomEvent<RetryLastTurnDetail | undefined>).detail;
    if (detail?.threadId !== threadId) return;
    listener();
  };
  window.addEventListener(RETRY_LAST_TURN_EVENT, handleEvent);
  return () => window.removeEventListener(RETRY_LAST_TURN_EVENT, handleEvent);
}

export interface RetryableTurn {
  readonly turnId: TurnId;
  readonly text: string;
  readonly attachments: ReadonlyArray<ChatAttachment>;
}

type RetryCandidateMessage = Pick<
  OrchestrationMessage,
  "role" | "turnId" | "text" | "attachments" | "hidden" | "createdAt"
>;

/**
 * The user message that started the latest turn, when that turn failed.
 *
 * `messages` must include hidden Commander messages. Normal user messages carry
 * no turn id, so the initiating message is the latest user message created at or
 * before the turn was requested. A user message tagged with the turn id wins
 * when one exists. If the initiating message is hidden, there is nothing to
 * retry.
 */
export function findRetryableTurn(input: {
  latestTurn: Pick<OrchestrationLatestTurn, "turnId" | "state" | "requestedAt"> | null;
  messages: ReadonlyArray<RetryCandidateMessage>;
}): RetryableTurn | null {
  const { latestTurn } = input;
  if (latestTurn === null || latestTurn.state !== "error") return null;

  const requestedAt = Date.parse(latestTurn.requestedAt);
  let tagged: RetryCandidateMessage | null = null;
  let initiating: RetryCandidateMessage | null = null;
  for (const message of input.messages) {
    if (message.role !== "user") continue;
    if (message.turnId === latestTurn.turnId) {
      tagged = message;
    } else if (Date.parse(message.createdAt) <= requestedAt) {
      initiating = message;
    }
  }
  const source = tagged ?? initiating;
  if (source === null || source.hidden === true) return null;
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

export type RetryUploadAttachment =
  | {
      readonly type: "image" | "file";
      readonly name: string;
      readonly mimeType: string;
      readonly sizeBytes: number;
      readonly dataUrl: string;
    }
  | {
      readonly type: "folder";
      readonly name: string;
      readonly path: string;
    };

/** Replaces the MIME type of a base64 data URL, keeping its payload. */
function withDataUrlMimeType(dataUrl: string, mimeType: string): string {
  const commaIndex = dataUrl.indexOf(",");
  if (commaIndex === -1) return dataUrl;
  return `data:${mimeType};base64,${dataUrl.slice(commaIndex + 1)}`;
}

/**
 * Re-reads every image and file of the failed message so it can be uploaded
 * again. Folders carry only a path, so they are re-sent as they are. Stored
 * attachments that cannot be fetched are dropped and counted, so the caller can
 * retry with the rest and tell the user.
 */
export async function rebuildRetryAttachments(input: {
  attachments: ReadonlyArray<ChatAttachment>;
  resolveUrl: (attachmentId: string) => string | undefined;
  readDataUrl: (url: string) => Promise<string>;
}): Promise<{ uploads: RetryUploadAttachment[]; droppedCount: number }> {
  const results = await Promise.all(
    input.attachments.map(async (attachment): Promise<RetryUploadAttachment | null> => {
      if (attachment.type === "folder") {
        return { type: "folder", name: attachment.name, path: attachment.path };
      }
      try {
        const url = input.resolveUrl(attachment.id);
        if (url === undefined) return null;
        const fetched = await input.readDataUrl(url);
        return {
          type: attachment.type,
          name: attachment.name,
          mimeType: attachment.mimeType,
          sizeBytes: attachment.sizeBytes,
          // Stored files are served as application/octet-stream, so the recorded type wins.
          dataUrl:
            attachment.type === "file" ? withDataUrlMimeType(fetched, attachment.mimeType) : fetched,
        };
      } catch {
        return null;
      }
    }),
  );
  const uploads = results.filter((upload): upload is RetryUploadAttachment => upload !== null);
  return { uploads, droppedCount: results.length - uploads.length };
}
