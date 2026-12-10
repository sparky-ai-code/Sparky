// Tracks checkpoint reverts whose caller stopped waiting for the outcome.
//
// A revert command is accepted before the checkpoint reactor runs it, so a
// caller that gives up on the outcome (timeout, dispatch failure, interrupt)
// cannot simply refuse: the queued revert would still rewind the thread later.
// The ledger lets the caller abandon a revert the reactor has not started yet,
// and lets the reactor skip such a revert. Once the reactor has started a
// revert it cannot be stopped, so the caller must wait for its outcome instead.
//
// Both checks run synchronously on the single JavaScript thread, so the
// reactor's claim and the caller's abandon cannot interleave.

const startedReverts = new Set<string>();
const abandonedReverts = new Set<string>();

/**
 * Called by a caller whose outcome wait timed out. Returns true when the revert
 * had not started, so it has been abandoned and must not run. Returns false when
 * the reactor already started it, so the caller has to wait for the outcome.
 */
export function abandonQueuedCheckpointRevert(commandId: string): boolean {
  if (startedReverts.has(commandId)) {
    return false;
  }
  abandonedReverts.add(commandId);
  return true;
}

/**
 * Called by the reactor before running a revert. Returns false when the caller
 * already abandoned it, in which case the reactor must not run it.
 */
export function claimCheckpointRevert(commandId: string): boolean {
  if (abandonedReverts.delete(commandId)) {
    return false;
  }
  startedReverts.add(commandId);
  return true;
}

/** Called by the reactor once a claimed revert has finished, successfully or not. */
export function releaseCheckpointRevert(commandId: string): void {
  startedReverts.delete(commandId);
}
