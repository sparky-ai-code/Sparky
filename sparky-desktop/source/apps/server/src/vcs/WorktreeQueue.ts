import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";

interface Burst {
  readonly mutex: Semaphore.Semaphore;
  readonly bases: Map<string, string>;
  users: number;
}

/**
 * A burst lasts only while this driver has overlapping requests for the same
 * common Git directory. A later launch gets a fresh revision, never a TTL hit.
 * Waiting for a busy repo doesn't occupy one of the global checkout slots.
 */
export function makeWorktreeQueue(maxConcurrent = 4) {
  const active = new Map<string, Burst>();
  const capacity = Semaphore.makeUnsafe(maxConcurrent);
  return <A, E, R>(key: string, run: (bases: Map<string, string>) => Effect.Effect<A, E, R>) =>
    Effect.acquireUseRelease(
      Effect.sync(() => {
        const burst = active.get(key) ?? {
          mutex: Semaphore.makeUnsafe(1),
          bases: new Map<string, string>(),
          users: 0,
        };
        burst.users++;
        active.set(key, burst);
        return burst;
      }),
      (burst) =>
        burst.mutex.withPermit(capacity.withPermit(Effect.suspend(() => run(burst.bases)))),
      (burst) =>
        Effect.sync(() => {
          if (--burst.users === 0) active.delete(key);
        }),
    );
}

// Only retry known short-lived lock contention. Never mask a permissions
// problem, malformed ref, existing target or other preparation failure.
export function isWorktreeLockContention(stderr: string): boolean {
  return /(?:cannot lock ref|could not lock config file|unable to create .*\.lock).*?file exists/i.test(
    stderr,
  );
}
