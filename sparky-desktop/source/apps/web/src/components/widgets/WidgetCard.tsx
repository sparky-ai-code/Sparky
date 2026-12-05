import type { ReactNode } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "../Hugeicons";
import { cn } from "~/lib/utils";

/** "Needs your input" pill shown above a widget that is waiting on the user. */
export function WidgetStatusPill({ label = "Needs your input" }: { label?: string }) {
  return (
    <div className="mb-2 flex items-center gap-1.5 pl-2" data-slot="widget-status-pill">
      <span className="relative flex size-4 items-center justify-center rounded-full border-[1.5px] border-amber-400/80">
        <span className="size-2 rounded-full bg-amber-400" />
      </span>
      <span className="rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-[12px] text-amber-800 leading-4 dark:bg-amber-400/10 dark:text-amber-300">
        {label}
      </span>
    </div>
  );
}

export function WidgetPager({
  index,
  total,
  onPrevious,
  onNext,
}: {
  index: number;
  total: number;
  onPrevious: () => void;
  onNext: () => void;
}) {
  const arrow =
    "flex size-5 items-center justify-center rounded text-foreground/80 outline-none transition-colors enabled:hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 disabled:text-muted-foreground/45 disabled:cursor-default";
  return (
    <div className="flex shrink-0 items-center gap-2" data-slot="widget-pager">
      <button
        type="button"
        aria-label="Previous question"
        className={arrow}
        disabled={index <= 0}
        onClick={onPrevious}
      >
        <ChevronLeftIcon className="size-3.5" />
      </button>
      <span className="text-[12px] text-muted-foreground tabular-nums">
        {index + 1} of {total}
      </span>
      <button
        type="button"
        aria-label="Next question"
        className={arrow}
        disabled={index >= total - 1}
        onClick={onNext}
      >
        <ChevronRightIcon className="size-3.5" />
      </button>
    </div>
  );
}

/** Shared chrome for every widget kind: card, header bar (title + optional pager), body, footer. */
export function WidgetCard({
  title,
  headerEnd,
  footer,
  children,
  className,
}: {
  title: ReactNode;
  headerEnd?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      data-slot="widget-card"
      className={cn(
        "w-full max-w-[500px] overflow-hidden rounded-[12px] border border-border bg-card text-card-foreground",
        className,
      )}
    >
      <header className="flex min-h-[46px] items-center justify-between gap-4 bg-[#f3f3f3] px-[18px] dark:bg-muted">
        <h3 className="font-normal text-[14px] text-foreground leading-5">{title}</h3>
        {headerEnd}
      </header>
      {children}
      {footer ? (
        <footer className="flex items-center justify-end gap-2 px-[14px] pt-3 pb-[17px]">
          {footer}
        </footer>
      ) : null}
    </section>
  );
}

export function WidgetKeycap({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[5px] border border-white/25 px-1 font-sans text-[10px] text-amber-200 leading-none">
      {children}
    </kbd>
  );
}
