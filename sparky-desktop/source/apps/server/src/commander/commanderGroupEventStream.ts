import type { CommanderGroupEvent } from "@sparky/contracts";

/**
 * Live feed of group events for the push channel (subscribeCommanderGroupEvents).
 * An event is published only after it is written to the transcript, so a client
 * that reads the transcript after a push never misses a stored event.
 *
 * @module commander/commanderGroupEventStream
 */
type Listener = (event: CommanderGroupEvent) => void;

const listeners = new Set<Listener>();

/** Subscribe to new group events. Returns the unsubscribe function. */
export function subscribeCommanderGroupEvents(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Push one stored group event to every subscriber. A throwing listener is isolated. */
export function publishCommanderGroupEvent(event: CommanderGroupEvent): void {
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // One broken subscriber must not stop the others from receiving the event.
    }
  }
}
