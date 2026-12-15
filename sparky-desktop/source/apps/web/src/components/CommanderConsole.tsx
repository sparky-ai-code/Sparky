import type {
  CommanderCrewMember,
  CommanderIcon as IconValue,
  ScopedThreadRef,
} from "@sparky/contracts";
import { buildActivityRows } from "@sparky/shared/commanderActivityView";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowUpRightIcon,
  CheckCircle2Icon,
  ChevronDownIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  CircleDashedIcon,
  CircleHelpIcon,
  CirclePauseIcon,
  CircleXIcon,
  ClockIcon,
  LoaderCircleIcon,
  RefreshCwIcon,
  ShieldQuestionIcon,
} from "lucide-react";
import { useEffect, useEffectEvent, useId, useMemo, useRef, useState } from "react";

import { cn } from "../lib/utils";
import { useEnvironmentThreadRefs } from "../state/entities";
import { useEnvironmentQuery } from "../state/query";
import { serverEnvironment } from "../state/server";
import { buildThreadRouteParams } from "../threadRoutes";
import { formatRelativeTimeLabel } from "../timestampFormat";
import { CommanderActivityView } from "./CommanderActivityView";
import { CommanderIcon } from "./CommanderIcon";

type CrewStatus = CommanderCrewMember["status"];
type View = "crew" | "attention" | "running" | "inbox";
const LAMP = "text-amber-700 dark:text-amber-300";
const COOL = "text-sky-700 dark:text-sky-300";

const statusInfo = {
  approval: { label: "Needs approval", icon: ShieldQuestionIcon, tone: LAMP, group: "attention" },
  input: { label: "Needs an answer", icon: CircleHelpIcon, tone: LAMP, group: "attention" },
  review: { label: "Review plan", icon: CircleAlertIcon, tone: LAMP, group: "attention" },
  failed: { label: "Failed", icon: CircleXIcon, tone: "text-destructive", group: "attention" },
  running: { label: "Running", icon: LoaderCircleIcon, tone: COOL, group: "running" },
  starting: { label: "Starting", icon: ClockIcon, tone: COOL, group: "running" },
  done: {
    label: "Done",
    icon: CheckCircle2Icon,
    tone: "text-emerald-700 dark:text-emerald-400",
    group: "rest",
  },
  stopped: {
    label: "Stopped",
    icon: CirclePauseIcon,
    tone: "text-muted-foreground",
    group: "rest",
  },
  idle: { label: "Idle", icon: CircleDashedIcon, tone: "text-muted-foreground", group: "rest" },
} satisfies Record<
  CrewStatus,
  { label: string; icon: typeof ClockIcon; tone: string; group: string }
>;

const order: Record<string, number> = { attention: 0, running: 1, rest: 2 };
const action =
  "rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50";

interface CommanderConsoleProps {
  readonly threadRef: ScopedThreadRef;
  readonly icon: IconValue;
  readonly request: string | undefined;
  readonly decision: string | null;
  readonly onReview: () => void;
  readonly onDraft: (text: string) => boolean;
}

/** A read-only roster above a Commander's existing conversation. Never dispatch a turn from here. */
export function CommanderConsole({
  threadRef,
  icon,
  request,
  decision,
  onReview,
  onDraft,
}: CommanderConsoleProps) {
  const { threadId, environmentId } = threadRef;
  const [open, setOpen] = useState(true);
  const [view, setView] = useState<View>("crew");
  const [selected, select] = useState<string | null>(null);
  const [notice, setNotice] = useState(false);
  const region = useId();
  const listArea = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const visibleRefs = useEnvironmentThreadRefs(environmentId);
  const routes = useMemo(
    () => new Map<string, ScopedThreadRef>(visibleRefs.map((ref) => [ref.threadId, ref])),
    [visibleRefs],
  );
  const query = useEnvironmentQuery(
    serverEnvironment.commanderActivityList({
      environmentId,
      input: { threadId, limit: 100, includeCrew: true },
    }),
  );
  const refreshIfVisible = useEffectEvent(() => {
    // Hidden documents, minimized panes and requests in flight do not poll.
    if (!document.hidden && content.current?.offsetWidth && !query.isPending) query.refresh();
  });
  useEffect(() => {
    const timer = window.setInterval(refreshIfVisible, open ? 15000 : 45000);
    document.addEventListener("visibilitychange", refreshIfVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshIfVisible);
    };
  }, [open]);

  const activity = useMemo(() => buildActivityRows(query.data?.entries ?? []), [query.data]);
  const crew = useMemo(
    () =>
      (query.data?.crew ?? []).toSorted(
        (a, b) =>
          (order[statusInfo[a.status].group] ?? 2) - (order[statusInfo[b.status].group] ?? 2),
      ),
    [query.data],
  );
  const attention =
    crew.filter((m) => statusInfo[m.status].group === "attention").length + (decision ? 1 : 0);
  const running = crew.filter((m) => statusInfo[m.status].group === "running").length;
  const roster = crew.filter((m) => view === "crew" || view === statusInfo[m.status].group);
  const tabs: [View, string, number | null][] = [
    ["crew", "Crew", query.data?.crew ? crew.length : null],
    ["attention", "Needs you", attention || null],
    ["running", "Running", running || null],
    [
      "inbox",
      "Inbox",
      activity.filter((row) => row.inboxStatus === "queued" || row.inboxStatus === "handling")
        .length || null,
    ],
  ];
  function draft(text: string) {
    const ok = onDraft(text);
    setNotice(!ok);
    if (ok) setOpen(false);
  }
  function choose(next: View) {
    listArea.current?.scrollTo({ top: 0 });
    setView(next);
    select(null);
    setNotice(false);
    setOpen(true);
    if (!open && !query.isPending) query.refresh();
  }

  return (
    <section
      ref={content}
      aria-label="Commander"
      className="@container flex max-h-[45%] min-h-0 shrink-0 flex-col border-b border-border text-[13px]"
    >
      <div className="mx-auto flex w-full max-w-[51rem] items-center gap-2 px-4 py-2">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2.5 rounded text-left focus-visible:outline-2 focus-visible:outline-ring"
          onClick={() => (open ? setOpen(false) : choose(view))}
          aria-expanded={open}
          aria-controls={region}
          aria-label={open ? "Collapse Commander" : "Expand Commander"}
        >
          <CommanderIcon icon={icon} className="size-8 shrink-0" />
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold">Commander</span>
            <span className="block truncate text-xs text-muted-foreground" title={request}>
              {open
                ? request || "Delegate work from this conversation."
                : query.data?.crew
                  ? `${crew.length} thread${crew.length === 1 ? "" : "s"} · ${running} running`
                  : "View crew and inbox"}
            </span>
          </span>
        </button>
        {!open && attention > 0 && (
          <button
            type="button"
            className={cn(action, "font-medium", LAMP)}
            onClick={() => choose("attention")}
          >
            {attention} need{attention === 1 ? "s" : ""} you
          </button>
        )}
        {open && (
          <button
            type="button"
            aria-label="Refresh crew"
            title="Refresh crew"
            className={action}
            disabled={query.isPending}
            onClick={() => query.refresh()}
          >
            <RefreshCwIcon
              className={cn("size-3.5", query.isPending && "motion-safe:animate-spin")}
            />
          </button>
        )}
        <button
          type="button"
          className={action}
          aria-label={open ? "Hide crew and inbox" : "Show crew and inbox"}
          aria-expanded={open}
          aria-controls={region}
          onClick={() => (open ? setOpen(false) : choose(view))}
        >
          <ChevronDownIcon className={cn("size-4", open && "rotate-180")} />
        </button>
      </div>
      <div
        id={region}
        ref={listArea}
        hidden={!open}
        className="mx-auto min-h-0 w-full max-w-[51rem] overflow-y-auto overscroll-contain px-4 pb-1"
      >
        <div
          className="sticky top-0 z-10 flex gap-4 overflow-x-auto border-b border-border bg-background"
          role="group"
          aria-label="Commander views"
        >
          {tabs.map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              onClick={() => choose(key)}
              aria-pressed={view === key}
              aria-label={label}
              aria-description={count === null ? undefined : String(count)}
              className={cn(
                "flex shrink-0 items-center gap-1.5 border-b-2 border-transparent py-2 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                view === key && "border-foreground text-foreground",
              )}
            >
              {label}
              {count !== null && (
                <span className={cn("tabular-nums opacity-80", key === "attention" && LAMP)}>
                  {count}
                </span>
              )}
            </button>
          ))}
        </div>
        <div key={view} className="min-w-0">
          {query.error && (
            <p role="status" className="py-2 text-destructive">
              Couldn’t refresh. {query.data ? "Showing the last update." : "Try again."}
            </p>
          )}
          {notice && (
            <p role="status" className="py-2 text-muted-foreground">
              The composer is busy. Nothing was added to your draft.
            </p>
          )}
          {decision && (view === "crew" || view === "attention") && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onReview();
              }}
              className="flex w-full items-center gap-2 border-b border-border/60 py-2 text-left hover:bg-accent"
            >
              <CircleHelpIcon className={cn("size-4 shrink-0", LAMP)} />
              <span className="min-w-0 flex-1 truncate" title={decision}>
                {decision}
              </span>
              <span className={cn("shrink-0 text-xs font-medium", LAMP)}>Review in chat ↓</span>
            </button>
          )}
          {!query.data && !query.error && (
            <p className="py-3 text-muted-foreground">Loading crew…</p>
          )}
          {query.data && view === "inbox" && <CommanderActivityView rows={activity} />}
          {query.data && view !== "inbox" && !query.data.crew && (
            <p className="py-3 text-muted-foreground">This server only provides inbox activity.</p>
          )}
          {query.data?.crew &&
            view !== "inbox" &&
            roster.length === 0 &&
            !(view === "attention" && decision) && (
              <div className="flex flex-wrap items-center justify-between gap-2 py-3 text-muted-foreground">
                {view === "attention"
                  ? "Nothing needs your attention."
                  : view === "running"
                    ? "No threads running."
                    : "No crew yet. Ask this Commander to delegate a task."}
                {view === "crew" && !decision && (
                  <button
                    type="button"
                    className={cn(action, "text-foreground")}
                    onClick={() =>
                      draft(
                        "Help me split this task across a crew. First, propose the roles and wait for my approval: ",
                      )
                    }
                  >
                    Draft a request
                  </button>
                )}
              </div>
            )}
          {view !== "inbox" && (
            <ul aria-label="Crew threads" className="divide-y divide-border/60">
              {roster.map((member) => {
                const { icon: Status, label, tone } = statusInfo[member.status];
                const route = member.kind === "watched" ? routes.get(member.threadId) : undefined;
                const expanded = selected === member.threadId;
                return (
                  <li key={member.threadId}>
                    <button
                      type="button"
                      className="flex w-full items-center gap-2.5 rounded-md py-2 text-left hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring"
                      aria-expanded={route ? undefined : expanded}
                      title={route ? "Open thread" : "Show crew details"}
                      onClick={() => {
                        if (route) {
                          void navigate({
                            to: "/$environmentId/$threadId",
                            params: buildThreadRouteParams(route),
                          });
                        } else {
                          select(expanded ? null : member.threadId);
                          setNotice(false);
                        }
                      }}
                    >
                      <Status
                        aria-hidden="true"
                        className={cn(
                          "size-4 shrink-0",
                          tone,
                          member.status === "running" && "motion-safe:animate-spin",
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate font-medium" title={member.title}>
                        {member.title}
                      </span>
                      <span className="hidden w-[21%] truncate text-xs text-muted-foreground @[560px]:block">
                        {member.model}
                      </span>
                      <span className={cn("shrink-0 text-xs font-medium @[450px]:w-28", tone)}>
                        {label}
                      </span>
                      <time
                        className="hidden w-16 shrink-0 truncate text-right text-xs text-muted-foreground @[450px]:block"
                        title={new Date(member.updatedAt).toLocaleString()}
                        dateTime={member.updatedAt}
                      >
                        {formatRelativeTimeLabel(member.updatedAt)}
                      </time>
                      {route ? (
                        <ArrowUpRightIcon
                          aria-hidden="true"
                          className="size-3.5 shrink-0 text-muted-foreground"
                        />
                      ) : (
                        <ChevronRightIcon
                          aria-hidden="true"
                          className={cn(
                            "size-3.5 shrink-0 text-muted-foreground",
                            expanded && "rotate-90",
                          )}
                        />
                      )}
                    </button>
                    {expanded && !route && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 pl-6 text-xs text-muted-foreground">
                        <span className="min-w-0 break-words">
                          {member.kind === "background"
                            ? "Background agent"
                            : "Watched thread unavailable"}{" "}
                          · {member.model} · {new Date(member.updatedAt).toLocaleString()}
                        </span>
                        {!decision && /^[a-zA-Z0-9_-]{1,128}$/.test(member.threadId) && (
                          <button
                            type="button"
                            className={cn(action, "font-medium text-foreground")}
                            title="Add a question to your draft without sending it."
                            onClick={() =>
                              draft(
                                `What’s the latest on thread ${member.threadId}? Summarize any blockers or decisions. Don’t change anything.`,
                              )
                            }
                          >
                            Draft a question
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
