import { describe, expect, it } from "vite-plus/test";

import { takePendingProcessEvent, type PendingProcessEventQueue } from "./pendingProcessEvents.ts";

describe("pending PTY events", () => {
  it("retires consumed payloads and compacts even if the queue never empties", () => {
    const backlog = 2048;
    const queue: PendingProcessEventQueue<number> = {
      pendingProcessEvents: Array.from({ length: backlog }, (_, index) => index),
      pendingProcessEventIndex: 0,
    };

    for (let index = 0; index < 12_000; index += 1) {
      expect(takePendingProcessEvent(queue)).toBe(index);
      if (queue.pendingProcessEventIndex > 0) {
        expect(queue.pendingProcessEvents[queue.pendingProcessEventIndex - 1]).toBeUndefined();
      }
      queue.pendingProcessEvents.push(index + backlog);
      expect(queue.pendingProcessEvents.length).toBeLessThanOrEqual(2 * backlog);
    }

    for (let index = 12_000; index < 12_000 + backlog; index += 1) {
      expect(takePendingProcessEvent(queue)).toBe(index);
    }
    expect(queue.pendingProcessEvents).toEqual([]);
    expect(queue.pendingProcessEventIndex).toBe(0);
    expect(takePendingProcessEvent(queue)).toBeUndefined();
  });

  it("keeps an exit behind all earlier output and starts from the front after a reset", () => {
    const queue: PendingProcessEventQueue<string> = {
      pendingProcessEvents: ["output", "exit"],
      pendingProcessEventIndex: 0,
    };
    expect(takePendingProcessEvent(queue)).toBe("output");
    expect(takePendingProcessEvent(queue)).toBe("exit");
    queue.pendingProcessEvents.push("new session");
    expect(takePendingProcessEvent(queue)).toBe("new session");
    expect(takePendingProcessEvent(queue)).toBeUndefined();
  });
});
