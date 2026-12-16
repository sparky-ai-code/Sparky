import { scopedThreadKey } from "@sparky/client-runtime/environment";
import type { ScopedThreadRef } from "@sparky/contracts";
import type { ThreadRouteTarget } from "../../threadRoutes";
import { deviceKey } from "./catchUp";

export const quietCompletionKey = (account: string | null) => deviceKey(account) + ":quiet-focused";

// Evaluate when the delayed result is delivered. The retained chat behind
// settings, a covered chat and another workspace's same-ID chat don't count.
export function silenceFocusedCompletion(input: {
  enabled: boolean;
  ref: ScopedThreadRef;
  current: ThreadRouteTarget | null;
  viewedThreadKey: string | null;
  focused: boolean;
  visible: boolean;
  covered: boolean;
}): boolean {
  return (
    input.enabled &&
    input.focused &&
    input.visible &&
    !input.covered &&
    input.current?.kind === "server" &&
    input.current.threadRef.environmentId === input.ref.environmentId &&
    input.current.threadRef.threadId === input.ref.threadId &&
    input.viewedThreadKey === scopedThreadKey(input.ref)
  );
}
