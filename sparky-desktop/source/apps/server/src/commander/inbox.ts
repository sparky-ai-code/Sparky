/**
 * Per-Commander inbox (spec section 3a).
 *
 * Messages run first in, first out, one at a time. A message that arrives while
 * another is in progress is queued and never interrupts it. Each message moves
 * through `queued` -> `handling` -> `done` (or `failed`), and each status change
 * is reported so the activity log can show it.
 *
 * The settings layer runs its changes through here, so two settings changes
 * never interleave their read-write-log steps.
 *
 * @module commander/inbox
 */

export type InboxStatus = "queued" | "handling" | "done" | "failed";

export interface InboxEvent<M> {
  readonly id: number;
  readonly status: InboxStatus;
  readonly message: M;
  readonly error?: string;
}

export interface CommanderInbox<M, R> {
  /** Add a message. Resolves with the handler's result when this message is done. */
  send(message: M): Promise<R>;
  /** Messages waiting to start, not counting the one in progress. */
  pendingCount(): number;
  /** True while a message is being handled. */
  isBusy(): boolean;
}

export interface CommanderInboxOptions<M, R> {
  readonly handle: (message: M) => Promise<R>;
  /** Called on every status change, for the activity log. Errors here are ignored. */
  readonly onEvent?: (event: InboxEvent<M>) => void;
}

/**
 * Create a serial FIFO inbox for one Commander. The handler is never called for
 * two messages at once. A handler error rejects only that message's promise; the
 * inbox keeps going with the next message.
 */
export function createCommanderInbox<M, R>(options: CommanderInboxOptions<M, R>): CommanderInbox<M, R> {
  type Job = {
    readonly id: number;
    readonly message: M;
    readonly resolve: (value: R) => void;
    readonly reject: (reason: unknown) => void;
  };

  const queue: Job[] = [];
  let nextId = 1;
  let busy = false;

  const emit = (event: InboxEvent<M>) => {
    try {
      options.onEvent?.(event);
    } catch {
      // A logging failure must not stop the inbox.
    }
  };

  const drain = async (): Promise<void> => {
    if (busy) return;
    const job = queue.shift();
    if (!job) return;
    busy = true;
    emit({ id: job.id, status: "handling", message: job.message });
    try {
      const result = await options.handle(job.message);
      emit({ id: job.id, status: "done", message: job.message });
      job.resolve(result);
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      emit({ id: job.id, status: "failed", message: job.message, error: text });
      job.reject(error);
    } finally {
      busy = false;
      void drain();
    }
  };

  return {
    send(message) {
      return new Promise<R>((resolve, reject) => {
        const id = nextId++;
        queue.push({ id, message, resolve, reject });
        emit({ id, status: "queued", message });
        void drain();
      });
    },
    pendingCount: () => queue.length,
    isBusy: () => busy,
  };
}
