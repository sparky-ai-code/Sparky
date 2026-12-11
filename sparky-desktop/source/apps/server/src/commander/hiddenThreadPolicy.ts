/**
 * Decides whether a `sparky_thread_create` call may start a hidden thread.
 *
 * Hidden threads have no sidebar entry and no notifications. A Commander starts
 * its agents visible by default. It may start a hidden one only when the user
 * asked for hidden threads in the request that the Commander is working on.
 * That request is the Commander's latest chat message from the user. Inbox turns
 * are hidden messages, so they never count as the user's request.
 *
 * Pure on purpose: the MCP handler gathers the inputs and applies the decision.
 *
 * @module commander/hiddenThreadPolicy
 */

export type HiddenThreadCreateDecision =
  | { readonly kind: "allow" }
  | { readonly kind: "reject"; readonly message: string };

export const COMMANDER_HIDDEN_THREAD_REJECTION =
  "A Commander can start a hidden thread only when the user explicitly asks for hidden threads in the request. " +
  "Omit hidden to start the agent visible, or ask the user to request a hidden thread.";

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

/** True when the user's request explicitly asks for hidden threads. */
export function requestsHiddenThreads(request: string | null): boolean {
  return request !== null && /\bhidden\b/i.test(request);
}

export function decideHiddenThreadCreate(input: {
  readonly hidden: boolean | undefined;
  readonly creatorIsCommander: boolean;
  readonly latestUserRequest: string | null;
}): HiddenThreadCreateDecision {
  // Visible creation, and every non-Commander caller, keeps the existing behavior.
  if (input.hidden !== true || !input.creatorIsCommander) return { kind: "allow" };
  if (requestsHiddenThreads(input.latestUserRequest)) return { kind: "allow" };
  return { kind: "reject", message: COMMANDER_HIDDEN_THREAD_REJECTION };
}
