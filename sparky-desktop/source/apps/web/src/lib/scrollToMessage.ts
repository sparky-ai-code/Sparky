const RETRY_INTERVAL_MS = 100;
const MAX_ATTEMPTS = 60;
const HIGHLIGHT_CLASSES = ["rounded-md", "ring-1", "ring-primary/50"];
const HIGHLIGHT_DURATION_MS = 1_500;

/**
 * Scrolls the timeline row for `messageId` into view once it has rendered.
 *
 * Messages for a thread can arrive after navigation, so this retries for a
 * bounded time. Returns a cleanup function that cancels pending retries.
 */
export function scrollToMessageWhenRendered(messageId: string): () => void {
  let attempts = 0;
  let retryTimer: number | undefined;
  let highlightTimer: number | undefined;
  let highlighted: HTMLElement | null = null;

  const attempt = () => {
    const element = document.querySelector<HTMLElement>(
      `[data-message-id="${CSS.escape(messageId)}"]`,
    );
    if (element) {
      element.scrollIntoView({ block: "center", behavior: "smooth" });
      element.classList.add(...HIGHLIGHT_CLASSES);
      highlighted = element;
      highlightTimer = window.setTimeout(() => {
        highlighted?.classList.remove(...HIGHLIGHT_CLASSES);
      }, HIGHLIGHT_DURATION_MS);
      return;
    }
    attempts += 1;
    if (attempts < MAX_ATTEMPTS) {
      retryTimer = window.setTimeout(attempt, RETRY_INTERVAL_MS);
    }
  };

  attempt();

  return () => {
    window.clearTimeout(retryTimer);
    window.clearTimeout(highlightTimer);
    highlighted?.classList.remove(...HIGHLIGHT_CLASSES);
  };
}
