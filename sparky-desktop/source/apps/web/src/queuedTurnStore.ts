import type {
  CommandId,
  EnvironmentId,
  MessageId,
  ModelSelection,
  OrchestrationThreadShell,
  PreviewAnnotationPayload,
  ProviderInteractionMode,
  RuntimeMode,
  ThreadId,
} from "@sparky/contracts";
import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";

import { QUEUED_TURN_STORAGE_KEY } from "./clientPersistenceStorage";
import type { ElementContextDraft } from "./lib/elementContext";
import type { TerminalContextDraft } from "./lib/terminalContext";
import type { ReviewCommentContext } from "./reviewCommentContext";

// A message the user queued to send after the running turn finishes. v1 keeps
// one queued message per thread. The payload is ready to send; the draft keeps
// the composer content so Edit can put it back.

/** An image attached to a queued message, with its bytes inline as a data URL. */
export interface QueuedTurnImage {
  readonly type: "image";
  readonly name: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly dataUrl: string;
}

export interface QueuedTurnPayload {
  /** Fixed when the message is queued, so a retry carries the same message identity. */
  readonly messageId: MessageId;
  readonly text: string;
  readonly title: string;
  readonly modelSelection: ModelSelection;
  readonly runtimeMode: RuntimeMode;
  readonly interactionMode: ProviderInteractionMode;
  readonly workspaceContext: "project" | "none";
  readonly attachments: QueuedTurnImage[];
}

export interface QueuedTurnDraft {
  readonly prompt: string;
  /** Keeps each composer image id, which preview annotations are matched by. */
  readonly images: Array<QueuedTurnImage & { readonly id: string }>;
  readonly terminalContexts: TerminalContextDraft[];
  readonly elementContexts: ElementContextDraft[];
  readonly previewAnnotations: PreviewAnnotationPayload[];
  readonly reviewComments: ReviewCommentContext[];
}

/**
 * - `queued`: waiting for the thread to settle, then dispatched automatically.
 * - `held`: the turn failed or was interrupted; waits for the user to Send or Remove.
 * - `dispatching`: the start-turn request is in flight.
 * - `editing`: the message is being turned back into composer content.
 */
export type QueuedTurnStatus = "queued" | "held" | "dispatching" | "editing";

export interface QueuedTurnEntry {
  readonly threadKey: string;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly queuedAt: string;
  readonly status: QueuedTurnStatus;
  /** Set when the user chose Send on a held message, so it goes out without waiting. */
  readonly userReleased: boolean;
  readonly failureMessage: string | null;
  readonly payload: QueuedTurnPayload;
  readonly draft: QueuedTurnDraft;
  /**
   * The command id of the last start-turn request. It is kept after an ambiguous
   * failure, so the server can deduplicate a request that did land. It is cleared
   * after a definitive rejection, so the next Send is a new command.
   */
  readonly commandId?: CommandId | null;
}

export type QueuedTurnShellSnapshot = Pick<
  OrchestrationThreadShell,
  "latestTurn" | "session" | "hasPendingApprovals" | "hasPendingUserInput"
>;

export type QueuedTurnReadiness = "busy" | "settled" | "failed";

/**
 * Whether a thread can take a queued message. It is settled when no turn is
 * active, nothing waits on an approval or user input, and the latest turn
 * completed. A latest turn that ended in an error or was interrupted is failed.
 */
export function resolveQueuedTurnReadiness(shell: QueuedTurnShellSnapshot): QueuedTurnReadiness {
  if (shell.session?.activeTurnId != null) return "busy";
  const latestTurn = shell.latestTurn;
  // A terminal failure is classified before pending requests. A provider failure
  // can leave a stale approval row behind, and it must not block the queue forever.
  if (latestTurn === null) {
    // An interrupted or errored session can lose its latest turn in the projection.
    const status = shell.session?.status;
    if (status === "interrupted" || status === "error") return "failed";
  } else if (latestTurn.state === "error" || latestTurn.state === "interrupted") {
    return "failed";
  }
  if (shell.hasPendingApprovals || shell.hasPendingUserInput) return "busy";
  if (latestTurn === null) return "settled";
  if (latestTurn.state === "running") return "busy";
  if (latestTurn.state === "completed") return "settled";
  return "failed";
}

interface QueuedTurnState {
  readonly entriesByThreadKey: Readonly<Record<string, QueuedTurnEntry>>;
  readonly enqueue: (entry: QueuedTurnEntry) => void;
  readonly update: (
    threadKey: string,
    patch: Partial<Pick<QueuedTurnEntry, "status" | "userReleased" | "failureMessage" | "commandId">>,
  ) => void;
  /** Marks a held message for sending now, as if the turn had settled. */
  readonly release: (threadKey: string) => void;
  readonly remove: (threadKey: string) => void;
}

function isQueuedTurnEntryShape(value: unknown): value is QueuedTurnEntry {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<QueuedTurnEntry>;
  return typeof candidate.threadKey === "string" && candidate.payload !== undefined;
}

/**
 * Turns persisted entries back into live ones after a reload. A message that
 * was mid-dispatch cannot be known to have gone out, so it is held rather than
 * sent again.
 */
export function restoreQueuedTurnEntries(
  persisted: unknown,
): Record<string, QueuedTurnEntry> {
  if (typeof persisted !== "object" || persisted === null) return {};
  const entries = (persisted as { entriesByThreadKey?: unknown }).entriesByThreadKey;
  if (typeof entries !== "object" || entries === null) return {};
  const restored: Record<string, QueuedTurnEntry> = {};
  for (const [threadKey, value] of Object.entries(entries)) {
    if (!isQueuedTurnEntryShape(value)) continue;
    if (value.status === "dispatching") {
      restored[threadKey] = {
        ...value,
        status: "held",
        userReleased: false,
        failureMessage: "Not sent: the app closed before the message was confirmed.",
      };
    } else if (value.status === "editing") {
      restored[threadKey] = {
        ...value,
        status: "held",
        userReleased: false,
        failureMessage: "Still queued: the edit was interrupted by a reload.",
      };
    } else {
      restored[threadKey] = { ...value, userReleased: false };
    }
  }
  return restored;
}

// A full or unavailable localStorage must not break queue actions: the
// in-memory queue keeps working, and only persistence is lost.
const resilientLocalStorage: StateStorage = {
  getItem: (name) => {
    try {
      return localStorage.getItem(name);
    } catch (error) {
      console.error("Could not read queued messages.", error);
      return null;
    }
  },
  setItem: (name, value) => {
    try {
      localStorage.setItem(name, value);
    } catch (error) {
      console.error("Could not save queued messages.", error);
      // The stored copy is now stale. Drop it, so a reload cannot resend a message
      // that was already dispatched or removed in memory.
      try {
        localStorage.removeItem(name);
      } catch {
        // Nothing more can be done: storage is unavailable.
      }
    }
  },
  removeItem: (name) => {
    try {
      localStorage.removeItem(name);
    } catch (error) {
      console.error("Could not clear queued messages.", error);
    }
  },
};

export const useQueuedTurnStore = create<QueuedTurnState>()(
  persist(
    (set) => ({
      entriesByThreadKey: {},
      enqueue: (entry) =>
        set((state) => ({
          entriesByThreadKey: { ...state.entriesByThreadKey, [entry.threadKey]: entry },
        })),
      update: (threadKey, patch) =>
        set((state) => {
          const entry = state.entriesByThreadKey[threadKey];
          if (entry === undefined) return state;
          return {
            entriesByThreadKey: { ...state.entriesByThreadKey, [threadKey]: { ...entry, ...patch } },
          };
        }),
      release: (threadKey) =>
        set((state) => {
          const entry = state.entriesByThreadKey[threadKey];
          if (entry === undefined) return state;
          return {
            entriesByThreadKey: {
              ...state.entriesByThreadKey,
              [threadKey]: { ...entry, status: "queued", userReleased: true, failureMessage: null },
            },
          };
        }),
      remove: (threadKey) =>
        set((state) => {
          if (state.entriesByThreadKey[threadKey] === undefined) return state;
          const next = { ...state.entriesByThreadKey };
          delete next[threadKey];
          return { entriesByThreadKey: next };
        }),
    }),
    {
      name: QUEUED_TURN_STORAGE_KEY,
      storage: createJSONStorage(() => resilientLocalStorage),
      partialize: (state) => ({ entriesByThreadKey: state.entriesByThreadKey }),
      merge: (persisted, current) => ({
        ...current,
        entriesByThreadKey: restoreQueuedTurnEntries(persisted),
      }),
    },
  ),
);

export function useQueuedTurnEntry(threadKey: string | null): QueuedTurnEntry | null {
  return useQueuedTurnStore((state) =>
    threadKey === null ? null : (state.entriesByThreadKey[threadKey] ?? null),
  );
}
