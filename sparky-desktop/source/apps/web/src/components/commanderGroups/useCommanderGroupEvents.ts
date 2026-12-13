import type { GroupChatEvent } from "./commanderGroupChat.logic";

/**
 * Event stream and send for one group. This is the seam for the server side:
 * agent A owns the sendMessage RPC and the push channel, and neither is in
 * the contracts yet. Until they are, the stream is empty and sending is off.
 */
export function useCommanderGroupEvents(_groupId: string): {
  readonly events: readonly GroupChatEvent[];
  readonly send: ((text: string) => void) | null;
} {
  return { events: [], send: null };
}
