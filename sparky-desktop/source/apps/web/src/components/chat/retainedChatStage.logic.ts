import type { MessageFocusRequest } from "./MessagesTimeline";
import { resolveThreadRouteTarget, type ThreadRouteTarget } from "../../threadRoutes";

export const CHAT_THREAD_ROUTE_ID = "/_chat/$environmentId/$threadId";
export const CHAT_DRAFT_ROUTE_ID = "/_chat/draft/$draftId";

interface RouteMatchLike {
  readonly routeId: string;
  readonly params: unknown;
  readonly search?: unknown;
}

export function isSettingsPathname(pathname: string): boolean {
  return /^\/settings(\/|$)/.test(pathname);
}

/** The innermost matched chat route (server thread or draft), if any. */
export function findChatRouteMatch<T extends RouteMatchLike>(
  matches: ReadonlyArray<T>,
): T | null {
  return (
    matches.find(
      (match) => match.routeId === CHAT_THREAD_ROUTE_ID || match.routeId === CHAT_DRAFT_ROUTE_ID,
    ) ?? null
  );
}

/**
 * The chat to render for the current location. Settings is a sibling route of the chat routes,
 * so while it is open no chat route is matched; the chat shown last stays rendered behind it.
 * Any other route shows no chat, and returning to a chat route replaces the retained target.
 */
export function resolveChatStageTarget(input: {
  readonly pathname: string;
  readonly routeTarget: ThreadRouteTarget | null;
  readonly retainedTarget: ThreadRouteTarget | null;
}): ThreadRouteTarget | null {
  if (input.routeTarget) return input.routeTarget;
  return isSettingsPathname(input.pathname) ? input.retainedTarget : null;
}

export function chatRouteTargetFromMatch(match: RouteMatchLike | null): ThreadRouteTarget | null {
  if (!match) return null;
  return resolveThreadRouteTarget(
    match.params as Partial<Record<"environmentId" | "threadId" | "draftId", string | undefined>>,
  );
}

export function focusRequestFromChatSearch(search: unknown): MessageFocusRequest | undefined {
  const { messageId, focusRequestId } = (search ?? {}) as {
    messageId?: unknown;
    focusRequestId?: unknown;
  };
  if (typeof messageId !== "string") return undefined;
  return {
    messageId,
    requestId: typeof focusRequestId === "string" ? focusRequestId : messageId,
  } as MessageFocusRequest;
}
