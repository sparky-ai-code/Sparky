import { ChevronDownIcon, ChevronUpIcon, XIcon } from "lucide-react";
import { useEffect, useRef } from "react";

import { cn } from "~/lib/utils";

interface ThreadFindBarProps {
  query: string;
  counterLabel: string;
  hasMatches: boolean;
  /** Changes each time the bar should take focus, even if already open. */
  focusToken: number;
  onQueryChange: (query: string) => void;
  onNext: () => void;
  onPrevious: () => void;
  onClose: () => void;
}

export function ThreadFindBar({
  query,
  counterLabel,
  hasMatches,
  focusToken,
  onQueryChange,
  onNext,
  onPrevious,
  onClose,
}: ThreadFindBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, [focusToken]);

  return (
    <div
      role="search"
      className="absolute top-2 right-4 z-30 flex items-center gap-1 rounded-lg border border-border bg-popover px-2 py-1 text-popover-foreground shadow-lg"
      onKeyDown={(event) => {
        // Escape closes from anywhere in the bar, including the nav buttons.
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <input
        ref={inputRef}
        type="text"
        value={query}
        placeholder="Find in thread"
        aria-label="Find in thread"
        spellCheck={false}
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={(event) => {
          // Enter steps matches here only; buttons get their own click handling.
          if (event.key === "Enter") {
            event.preventDefault();
            if (event.shiftKey) {
              onPrevious();
            } else {
              onNext();
            }
          }
        }}
        className="w-48 bg-transparent px-1 py-0.5 text-sm outline-none placeholder:text-muted-foreground"
      />
      <span
        aria-live="polite"
        className={cn(
          "min-w-16 text-right text-xs tabular-nums text-muted-foreground",
          query.trim().length > 0 && !hasMatches && "text-destructive",
        )}
      >
        {counterLabel}
      </span>
      <button
        type="button"
        aria-label="Previous match"
        title="Previous match (Shift+Enter)"
        disabled={!hasMatches}
        onClick={onPrevious}
        className="rounded p-1 hover:bg-accent disabled:opacity-40"
      >
        <ChevronUpIcon className="size-4" />
      </button>
      <button
        type="button"
        aria-label="Next match"
        title="Next match (Enter)"
        disabled={!hasMatches}
        onClick={onNext}
        className="rounded p-1 hover:bg-accent disabled:opacity-40"
      >
        <ChevronDownIcon className="size-4" />
      </button>
      <button
        type="button"
        aria-label="Close find"
        title="Close (Esc)"
        onClick={onClose}
        className="rounded p-1 hover:bg-accent"
      >
        <XIcon className="size-4" />
      </button>
    </div>
  );
}
