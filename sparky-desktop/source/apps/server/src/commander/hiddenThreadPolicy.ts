/**
 * Decides whether a `sparky_thread_create` call starts a hidden thread.
 *
 * Hidden threads have no sidebar entry and no notifications. A Commander starts
 * its agents hidden by default, so omitting `hidden` or passing `hidden: true`
 * both create a hidden thread. A visible thread (`hidden: false`) is allowed only
 * when the user asked for one in the request that the Commander is working on.
 * That request is the Commander's latest chat message from the user, and it must
 * contain the word "visible". Inbox turns are hidden messages, so they never count
 * as the user's request.
 *
 * Pure on purpose: the MCP handler gathers the inputs and applies the decision.
 *
 * @module commander/hiddenThreadPolicy
 */

export type HiddenThreadCreateDecision =
  | { readonly kind: "allow"; readonly hidden: boolean | undefined }
  | { readonly kind: "reject"; readonly message: string };

export const COMMANDER_VISIBLE_THREAD_REJECTION =
  "A Commander starts threads hidden by default. Omit hidden, or set hidden to true. " +
  "Start a visible thread (hidden: false) only when the user explicitly asks for a visible thread in their latest message.";

export interface MessageLike {
  readonly role: string;
  readonly text: string;
  readonly hidden?: boolean | undefined;
  readonly createdAt: string;
}

/** The Commander's latest chat message from the user, or null when there is none. */
export function latestUserRequestText(messages: ReadonlyArray<MessageLike>): string | null {
  let latest: MessageLike | null = null;
  for (const message of messages) {
    if (message.role !== "user" || message.hidden === true) continue;
    // ISO-8601 timestamps sort lexicographically, so the page order does not matter.
    if (latest === null || message.createdAt > latest.createdAt) latest = message;
  }
  return latest?.text ?? null;
}

/** True when the user's request explicitly asks for a visible thread. */
export function requestsVisibleThreads(request: string | null): boolean {
  return request !== null && /\bvisible\b/i.test(request);
}

export function decideHiddenThreadCreate(input: {
  readonly hidden: boolean | undefined;
  readonly creatorIsCommander: boolean;
  readonly latestUserRequest: string | null;
}): HiddenThreadCreateDecision {
  // Every non-Commander caller keeps the existing behavior.
  if (!input.creatorIsCommander) return { kind: "allow", hidden: input.hidden };
  // A Commander's default, and an explicit hidden thread, are both hidden. No request is needed.
  if (input.hidden !== false) return { kind: "allow", hidden: true };
  // A visible thread needs the user to ask for one.
  if (requestsVisibleThreads(input.latestUserRequest)) return { kind: "allow", hidden: false };
  return { kind: "reject", message: COMMANDER_VISIBLE_THREAD_REJECTION };
}
