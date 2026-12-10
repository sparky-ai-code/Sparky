// @effect-diagnostics globalTimers:off
import { describe, expect, it } from "vite-plus/test";
import { createCommanderInbox, type InboxEvent } from "./inbox.ts";

/** A handler whose calls the test resolves by hand, to control timing. */
function manualHandler<M>() {
  const started: M[] = [];
  const waiters: Array<{ message: M; resolve: (v: string) => void; reject: (e: unknown) => void }> = [];
  const handle = (message: M) =>
    new Promise<string>((resolve, reject) => {
      started.push(message);
      waiters.push({ message, resolve, reject });
    });
  return { started, waiters, handle };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("commander inbox", () => {
  it("handles messages first in, first out", async () => {
    const h = manualHandler<string>();
    const inbox = createCommanderInbox<string, string>({ handle: h.handle });

    const a = inbox.send("a");
    const b = inbox.send("b");
    const c = inbox.send("c");
    await flush();
    expect(h.started).toEqual(["a"]);

    h.waiters[0]!.resolve("A");
    await flush();
    expect(h.started).toEqual(["a", "b"]);

    h.waiters[1]!.resolve("B");
    await flush();
    expect(h.started).toEqual(["a", "b", "c"]);

    h.waiters[2]!.resolve("C");
    await expect(Promise.all([a, b, c])).resolves.toEqual(["A", "B", "C"]);
  });

  it("never starts a newer message while one is in progress", async () => {
    const h = manualHandler<string>();
    const inbox = createCommanderInbox<string, string>({ handle: h.handle });
    void inbox.send("first");
    void inbox.send("second");
    await flush();
    expect(h.started).toEqual(["first"]);
    expect(inbox.isBusy()).toBe(true);
    expect(inbox.pendingCount()).toBe(1);
    h.waiters[0]!.resolve("ok");
  });

  it("rejects only the failing message and keeps going", async () => {
    const h = manualHandler<string>();
    const inbox = createCommanderInbox<string, string>({ handle: h.handle });
    const bad = inbox.send("bad");
    const good = inbox.send("good");
    await flush();
    h.waiters[0]!.reject(new Error("boom"));
    await expect(bad).rejects.toThrow("boom");
    await flush();
    h.waiters[1]!.resolve("fine");
    await expect(good).resolves.toBe("fine");
  });

  it("reports queued, handling, done in order", async () => {
    const events: InboxEvent<string>[] = [];
    const inbox = createCommanderInbox<string, string>({
      handle: async (message) => message.toUpperCase(),
      onEvent: (event) => events.push(event),
    });
    await inbox.send("x");
    expect(events.map((e) => e.status)).toEqual(["queued", "handling", "done"]);
    expect(events.every((e) => e.id === events[0]!.id)).toBe(true);
  });

  it("still runs the queue when the event listener throws", async () => {
    const inbox = createCommanderInbox<string, string>({
      handle: async (m) => m,
      onEvent: () => {
        throw new Error("log down");
      },
    });
    await expect(inbox.send("y")).resolves.toBe("y");
  });
});
