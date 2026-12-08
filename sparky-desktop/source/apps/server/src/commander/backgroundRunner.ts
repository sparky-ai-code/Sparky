/**
 * Background thread runner (spec section 3).
 *
 * A Commander summons background threads to do work. They never notify, never
 * appear in the sidebar or chat, and report only to their Commander. This module
 * owns the registry that maps a background thread to its Commander and the
 * create / follow-up / delete operations. It talks to the orchestration layer
 * through ports so it can be tested without the full server.
 *
 * @module commander/backgroundRunner
 */
import type { TriggerStore } from "./triggerStore.ts";

export interface BackgroundThreadPorts {
  /** Create a thread flagged as background. It must stay out of the sidebar and chat. */
  readonly createBackgroundThread: (input: {
    readonly threadId: string;
    readonly commanderId: string;
    readonly title: string;
  }) => Promise<void>;
  /** Start a turn on a background thread (the first prompt or a silent follow-up). */
  readonly startTurn: (input: { readonly threadId: string; readonly text: string }) => Promise<void>;
  /** Delete a background thread. Throws if it cannot be deleted. */
  readonly deleteThread: (threadId: string) => Promise<void>;
  readonly newThreadId: () => string;
}

export interface BackgroundRunner {
  /** Start a background thread for a Commander. Returns its thread id. */
  readonly summon: (input: {
    readonly commanderId: string;
    readonly title: string;
    readonly prompt: string;
  }) => Promise<string>;
  /**
   * Send a silent follow-up to the thread a trigger watches. Triggers may watch
   * a user thread too, so this does not require background ownership.
   */
  readonly sendFollowUp: (input: { readonly threadId: string; readonly text: string }) => Promise<void>;
  /**
   * Delete one background thread. Returns false when it cannot be deleted,
   * so the caller can report it instead of hiding it.
   */
  readonly deleteBackgroundThread: (threadId: string) => Promise<boolean>;
}

export function makeBackgroundRunner(input: {
  readonly store: TriggerStore;
  readonly ports: BackgroundThreadPorts;
}): BackgroundRunner {
  const { store, ports } = input;

  return {
    summon: async ({ commanderId, title, prompt }) => {
      const threadId = ports.newThreadId();
      // Register before creating so a fast finish event can always find its owner.
      await store.registerBackgroundThread(threadId, commanderId);
      try {
        await ports.createBackgroundThread({ threadId, commanderId, title });
        await ports.startTurn({ threadId, text: prompt });
      } catch (cause) {
        await store.forgetBackgroundThread(threadId);
        throw cause;
      }
      return threadId;
    },

    sendFollowUp: async ({ threadId, text }) => {
      await ports.startTurn({ threadId, text });
    },

    deleteBackgroundThread: async (threadId) => {
      if ((await store.backgroundOwner(threadId)) === null) {
        // Not one of ours: never delete a user-visible thread from here.
        return false;
      }
      try {
        await ports.deleteThread(threadId);
      } catch {
        return false;
      }
      await store.forgetBackgroundThread(threadId);
      return true;
    },
  };
}
