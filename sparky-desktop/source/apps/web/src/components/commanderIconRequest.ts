import { useSyncExternalStore } from "react";

/** The icon picker request: promote a thread, or change an existing Commander's icon. */
export type CommanderIconRequest = { readonly threadId: string; readonly mode: "promote" | "change" };

let iconRequest: CommanderIconRequest | null = null;
const listeners = new Set<() => void>();

export function requestCommanderIcon(request: CommanderIconRequest | null): void {
  iconRequest = request;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useCommanderIconRequest(): CommanderIconRequest | null {
  return useSyncExternalStore(subscribe, () => iconRequest, () => null);
}
