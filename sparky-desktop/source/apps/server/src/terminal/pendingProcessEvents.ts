const COMPACTION_MINIMUM = 1024;

export interface PendingProcessEventQueue<T> {
  pendingProcessEvents: Array<T | undefined>;
  pendingProcessEventIndex: number;
}

/** Retire consumed payloads even when a busy PTY never lets its queue go idle. */
export function takePendingProcessEvent<T>(queue: PendingProcessEventQueue<T>): T | undefined {
  const { pendingProcessEvents: events, pendingProcessEventIndex: index } = queue;
  const event = events[index];
  if (event === undefined || index + 1 === events.length) {
    queue.pendingProcessEvents = [];
    queue.pendingProcessEventIndex = 0;
    return event;
  }

  const consumed = index + 1;
  if (consumed >= COMPACTION_MINIMUM && consumed * 2 >= events.length) {
    // Compact infrequently so reads remain amortized O(1); retain only live
    // events when the consumed prefix accounts for most of the allocation.
    queue.pendingProcessEvents = events.slice(consumed);
    queue.pendingProcessEventIndex = 0;
  } else {
    events[index] = undefined;
    queue.pendingProcessEventIndex = consumed;
  }
  return event;
}
