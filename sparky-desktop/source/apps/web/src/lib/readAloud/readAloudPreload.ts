/**
 * Keeps the speech model loaded for the window session. A failed background load is
 * retried a few times, so a transient error at startup does not make the first click slow.
 * Failures are not reported here; the speaker button shows the real cause when clicked.
 */
export const READ_ALOUD_PRELOAD_RETRY_DELAYS_MS: readonly number[] = [5_000, 30_000, 120_000];

/**
 * Starts loading with `load` now and retries a failed attempt after each delay in
 * `retryDelaysMs`. Returns a function that cancels any pending retry.
 */
export function startReadAloudPreload(
  load: () => Promise<unknown>,
  retryDelaysMs: readonly number[] = READ_ALOUD_PRELOAD_RETRY_DELAYS_MS,
): () => void {
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const attempt = (retry: number) => {
    load().catch(() => {
      const delay = retryDelaysMs[retry];
      if (!cancelled && delay !== undefined) {
        timer = setTimeout(() => attempt(retry + 1), delay);
      }
    });
  };

  attempt(0);
  return () => {
    cancelled = true;
    clearTimeout(timer);
  };
}
