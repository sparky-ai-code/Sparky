/**
 * Listeners for hidden threads that an agent creates with sparky_thread_create.
 *
 * A Commander starts its agents as hidden threads, so the threads toolkit reports
 * each hidden creation here together with the creating thread. The Commander
 * automation layer registers the new thread as that Commander's background
 * thread. The toolkit does not import the Commander store, which keeps the MCP
 * layer free of Commander dependencies.
 *
 * @module commander/hiddenThreadCreated
 */

export type HiddenThreadCreatedListener = (input: {
  readonly threadId: string;
  readonly creatorThreadId: string;
}) => Promise<void> | void;

const listeners: HiddenThreadCreatedListener[] = [];

export function addHiddenThreadCreatedListener(listener: HiddenThreadCreatedListener): void {
  listeners.push(listener);
}

/**
 * Answers whether a thread is an active Commander. The Commander automation layer
 * registers it. Until then no thread is a Commander, so hidden creation is not restricted.
 */
export type CommanderThreadResolver = (threadId: string) => Promise<boolean> | boolean;

let commanderThreadResolver: CommanderThreadResolver = () => false;

export function setCommanderThreadResolver(resolver: CommanderThreadResolver): void {
  commanderThreadResolver = resolver;
}

export async function isCommanderThread(threadId: string): Promise<boolean> {
  return await commanderThreadResolver(threadId);
}

/**
 * Runs every listener in order. A failing listener rejects the returned promise,
 * so the caller can log it. Thread creation has already succeeded at that point.
 */
export async function notifyHiddenThreadCreated(input: {
  readonly threadId: string;
  readonly creatorThreadId: string;
}): Promise<void> {
  for (const listener of listeners) {
    await listener(input);
  }
}
