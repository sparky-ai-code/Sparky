import {
  type EnvironmentId,
  type MessageId,
  type ScopedThreadRef,
  type ServerProviderSkill,
  type TurnId,
} from "@sparky/contracts";
import { parseScopedThreadKey } from "@sparky/client-runtime/environment";
import { resolveChatListAnchoredEndSpace } from "@sparky/shared/chatList";
import {
  createContext,
  Fragment,
  memo,
  use,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type ComponentType,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import { LegendList, type LegendListRef } from "@legendapp/list/react";
import { FileDiff } from "@pierre/diffs/react";
import { deriveTimelineEntries } from "../../session-logic";
import { scrollToMessageWhenRendered } from "../../lib/scrollToMessage";
import { type TurnDiffSummary } from "../../types";
import {
  CHAT_INLINE_CHIP_CLASS_NAME,
  CHAT_INLINE_CHIP_LABEL_CLASS_NAME,
  COMPOSER_INLINE_CHIP_ICON_CLASS_NAME,
} from "../composerInlineChip";
import { formatAttachmentSize } from "./ComposerPendingAttachmentChips";
import { PierreEntryIcon } from "./PierreEntryIcon";
import { summarizeTurnDiffStats } from "../../lib/turnDiffTree";
import {
  getRenderablePatch,
  resolveDiffThemeName,
  resolveFileDiffPath,
} from "../../lib/diffRendering";
import ChatMarkdown from "../ChatMarkdown";
import {
  applyThreadFindHighlights,
  clearThreadFindHighlights,
  collectThreadFindRanges,
  revealThreadFindRange,
  type ThreadFindActive,
} from "./threadFind.logic";
import {
  ArchiveIcon,
  BookmarkIcon,
  BookmarkPlusIcon,
  BotIcon,
  BrainIcon,
  CircleDotIcon,
  CornerDownRightIcon,
  CalendarClockIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  EyeIcon,
  Code2Icon,
  FileIcon,
  FilePenLineIcon,
  FilePlus2Icon,
  FolderGit2Icon,
  FolderIcon,
  FolderSearchIcon,
  GlobeIcon,
  GitPullRequestIcon,
  HammerIcon,
  KeyboardIcon,
  ListChecksIcon,
  Maximize2Icon,
  MessageCircleIcon,
  MessagesSquareIcon,
  MousePointerClickIcon,
  PaintbrushIcon,
  PauseCircleIcon,
  PlugZapIcon,
  RotateCcwIcon,
  SendIcon,
  UnplugIcon,
  PencilRulerIcon,
  PlayCircleIcon,
  SearchIcon,
  SquarePenIcon,
  TerminalIcon,
  Trash2Icon,
  PencilIcon,
  Undo2Icon,
  WrenchIcon,
  XIcon,
  PlugIcon,
  SplitIcon,
  ActivityIcon,
  AppWindowIcon,
  ArrowDownUpIcon,
  BugIcon,
  CommandIcon,
  CrosshairIcon,
  DownloadIcon,
  HistoryIcon,
  LayoutGridIcon,
  ListTreeIcon,
  LogOutIcon,
  MenuIcon,
  MonitorIcon,
  MouseIcon,
  MousePointerIcon,
  MousePointer2Icon,
  MoveIcon,
  PaletteIcon,
  PanelsTopLeftIcon,
  PowerIcon,
  RadioIcon,
  LoaderIcon,
  RefreshCwIcon,
  RocketIcon,
  RouteIcon,
  ScanEyeIcon,
  SettingsIcon,
  ShieldCheckIcon,
  SlidersHorizontalIcon,
  SquareIcon,
  TextCursorInputIcon,
  ToggleRightIcon,
  TypeIcon,
  VideoIcon,
  ZoomInIcon,
} from "lucide-react";
import { Button } from "../ui/button";
import { type ComputerUseIconName, resolveComputerUseAction } from "./computerUseWorkEntry";
import { buildExpandedImagePreview, ExpandedImagePreview } from "./ExpandedImagePreview";
import { ProposedPlanCard } from "./ProposedPlanCard";
import { ChangedFilesTree } from "./ChangedFilesTree";
import { HtmlRenderCard } from "./HtmlRenderCard";
import { DiffStatLabel, hasNonZeroStat } from "./DiffStatLabel";
import { MessageCopyButton } from "./MessageCopyButton";
import { MessageReadAloudButton } from "./MessageReadAloudButton";
import {
  computeStableMessagesTimelineRows,
  deriveMessagesTimelineRows,
  normalizeCompactToolLabel,
  parseAgentThreadAttribution,
  resolveAssistantMessageCopyState,
  resolveTimelineIsAtEnd,
  resolveTimelineMinimapHasPersistentGutter,
  resolveTimelineMinimapHeightStyle,
  resolveTimelineMinimapHitStripWidth,
  resolveTimelineMinimapIndexFromPointer,
  resolveTimelineMinimapInteractiveWidth,
  resolveTimelineMinimapTickOffsetPx,
  resolveTimelineMinimapTopPercent,
  resolveTimelineMinimapTrackHeightPx,
  resolveStreamingMarkdownFlushDelay,
  TIMELINE_MINIMAP_ITEM_SPACING,
  resolveWorkEntryToolKey,
  claudeCodeToolHeading,
  type StableMessagesTimelineRowsState,
  type MessagesTimelineRow,
  TIMELINE_MINIMAP_MIN_ITEMS,
  type TimelineLatestTurn,
  type HiddenTurnStart,
  CONTINUED_WORKING_DIVIDER_TONE_CLASS,
} from "./MessagesTimeline.logic";
import { TerminalContextInlineChip } from "./TerminalContextInlineChip";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  deriveDisplayedUserMessageState,
  type ParsedTerminalContextEntry,
} from "~/lib/terminalContext";
import {
  extractTrailingElementContexts,
  type ParsedElementContextEntry,
} from "~/lib/elementContext";
import {
  extractTrailingPreviewAnnotation,
  type ParsedPreviewAnnotation,
} from "~/lib/previewAnnotation";
import { cn } from "~/lib/utils";
import { faviconUrlsForOrigin } from "~/lib/favicon";
import { type TimestampFormat } from "@sparky/contracts/settings";
import { getPluginById, PLUGINS, type PluginId } from "../plugins/pluginCatalog";
import { PluginLogo } from "../plugins/PluginLogo";
import type { StreamingTextAnimation } from "@sparky/contracts/settings";
import { formatChatTimestampTooltip, formatShortTimestamp } from "../../timestampFormat";

import {
  buildInlineTerminalContextText,
  formatInlineTerminalContextLabel,
  textContainsInlineTerminalContextLabels,
} from "./userMessageTerminalContexts";
import { SkillInlineText } from "./SkillInlineText";
import { formatWorkspaceRelativePath } from "../../filePathDisplay";
import {
  buildReviewCommentRenderablePatch,
  formatReviewCommentFence,
  parseReviewCommentMessageSegments,
  type ReviewCommentContext,
} from "../../reviewCommentContext";

// ---------------------------------------------------------------------------
// Context — shared state consumed by every row component via Context.
// Propagates through LegendList's memo boundaries for shared callbacks and
// non-row-scoped state. `nowIso` is intentionally excluded — self-ticking
// components (WorkingTimer, LiveElapsed) handle it.
// ---------------------------------------------------------------------------

/** Expansion record for a user body the find bar revealed, keyed by message id. */
interface FindUserBodyState {
  hitKey: string;
  expanded: boolean;
}

interface TimelineRowSharedState {
  timestampFormat: TimestampFormat;
  routeThreadKey: string;
  threadRef: ScopedThreadRef | null;
  workspaceContextEnabled: boolean;
  markdownCwd: string | undefined;
  resolvedTheme: "light" | "dark";
  workspaceRoot: string | undefined;
  skills: ReadonlyArray<Pick<ServerProviderSkill, "name" | "displayName">>;
  streamingTextAnimation: StreamingTextAnimation;
  activeThreadEnvironmentId: EnvironmentId | null;
  onRevertUserMessage: (messageId: MessageId) => void;
  onEditUserMessage?: ((messageId: MessageId) => void) | undefined;
  onImageExpand: (preview: ExpandedImagePreview) => void;
  onOpenTurnDiff: (turnId: TurnId, filePath?: string) => void;
  onToggleTurnFold: (turnId: TurnId) => void;
  onToggleWorkGroup: (groupId: string, anchorElement?: HTMLElement) => void;
  findActiveMessageId: string | null;
  findRevealKey: string | null;
  findBodyStates: Map<string, FindUserBodyState>;
}

interface TimelineRowActivityState {
  isWorking: boolean;
  isRevertingCheckpoint: boolean;
  activeTurnInProgress: boolean;
  /** Turn whose error row offers Retry, or null when retry is not available. */
  retryableTurnId: TurnId | null;
  isRetryingTurn: boolean;
  onRetryLastTurn: (() => void) | undefined;
}

const TimelineRowCtx = createContext<TimelineRowSharedState>(null!);
const TimelineRowActivityCtx = createContext<TimelineRowActivityState>(null!);
const TIMELINE_LIST_HEADER = <div className="h-3 sm:h-4" />;
const TIMELINE_LIST_FOOTER = <div className="h-3 sm:h-4" />;
const EMPTY_TIMELINE_SKILLS: ReadonlyArray<Pick<ServerProviderSkill, "name" | "displayName">> = [];

// ---------------------------------------------------------------------------
// Props (public API)
// ---------------------------------------------------------------------------

/** A search hit the user selected: jump to `messageId` once it is rendered. */
export interface MessageFocusRequest {
  readonly messageId: string;
  /** Unique per selection, so selecting the same hit again still jumps. */
  readonly requestId: string;
}

interface MessagesTimelineProps {
  isWorking: boolean;
  activeTurnInProgress: boolean;
  activeTurnStartedAt: string | null;
  listRef: React.RefObject<LegendListRef | null>;
  timelineEntries: ReturnType<typeof deriveTimelineEntries>;
  latestTurn: TimelineLatestTurn | null;
  runningTurnId: TurnId | null;
  turnDiffSummaryByAssistantMessageId: Map<MessageId, TurnDiffSummary>;
  routeThreadKey: string;
  onOpenTurnDiff: (turnId: TurnId, filePath?: string) => void;
  revertTurnCountByUserMessageId: Map<MessageId, number>;
  onRevertUserMessage: (messageId: MessageId) => void;
  onEditUserMessage?: (messageId: MessageId) => void;
  isRevertingCheckpoint: boolean;
  onImageExpand: (preview: ExpandedImagePreview) => void;
  activeThreadEnvironmentId: EnvironmentId | null;
  workspaceContextEnabled?: boolean;
  markdownCwd: string | undefined;
  resolvedTheme: "light" | "dark";
  timestampFormat: TimestampFormat;
  streamingTextAnimation?: StreamingTextAnimation;
  workspaceRoot: string | undefined;
  skills?: ReadonlyArray<Pick<ServerProviderSkill, "name" | "displayName">>;
  anchorMessageId: MessageId | null;
  onAnchorReady: (messageId: MessageId, anchorIndex: number) => void;
  onAnchorSizeChanged: (messageId: MessageId, size: number) => void;
  contentInsetEndAdjustment: number;
  onIsAtEndChange: (isAtEnd: boolean) => void;
  onManualNavigation: () => void;
  autoScrollThreads?: boolean;
  hideEmptyPlaceholder?: boolean;
  /** Commander thread name for the continued-working divider; null for other threads. */
  commanderName?: string | null;
  /** Hidden Commander turns and their start times, for the continued-working divider. */
  hiddenTurnStarts?: ReadonlyArray<HiddenTurnStart>;
  threadFindQuery?: string;
  threadFindActive?: ThreadFindActive | null;
  /** Bumped on each explicit find Next/Previous so a repeated hit is revealed again. */
  threadFindRevealToken?: number;
  /** Called when the user scrolls near the top; loads the next page of older messages. */
  onStartReached?: () => void;
  /** Turn whose failed error row should offer Retry; null hides the action. */
  retryableTurnId?: TurnId | null;
  isRetryingTurn?: boolean;
  onRetryLastTurn?: (() => void) | undefined;
  /** Search hit to jump to and highlight once its row is in `rows`. */
  focusRequest?: MessageFocusRequest | undefined;
}

// ---------------------------------------------------------------------------
// MessagesTimeline — list owner
// ---------------------------------------------------------------------------

export const MessagesTimeline = memo(function MessagesTimeline({
  isWorking,
  activeTurnInProgress,
  activeTurnStartedAt,
  listRef,
  timelineEntries,
  latestTurn,
  runningTurnId,
  turnDiffSummaryByAssistantMessageId,
  routeThreadKey,
  onOpenTurnDiff,
  revertTurnCountByUserMessageId,
  onRevertUserMessage,
  onEditUserMessage,
  isRevertingCheckpoint,
  onImageExpand,
  activeThreadEnvironmentId,
  workspaceContextEnabled = true,
  markdownCwd,
  resolvedTheme,
  timestampFormat,
  streamingTextAnimation = "lift",
  workspaceRoot,
  skills = EMPTY_TIMELINE_SKILLS,
  anchorMessageId,
  onAnchorReady,
  onAnchorSizeChanged,
  contentInsetEndAdjustment,
  onIsAtEndChange,
  onManualNavigation,
  autoScrollThreads = true,
  hideEmptyPlaceholder = false,
  threadFindQuery = "",
  threadFindActive = null,
  threadFindRevealToken = 0,
  onStartReached,
  retryableTurnId = null,
  isRetryingTurn = false,
  onRetryLastTurn,
  focusRequest,
  commanderName = null,
  hiddenTurnStarts,
}: MessagesTimelineProps) {
  const [expandedTurnIds, setExpandedTurnIds] = useState<ReadonlySet<TurnId>>(new Set());
  const [expandedWorkGroupIds, setExpandedWorkGroupIds] = useState<ReadonlySet<string>>(new Set());
  const [minimapStripMap] = useState(() => new Map<string, HTMLSpanElement>());
  const minimapScrollRef = useRef<HTMLDivElement | null>(null);

  const onToggleTurnFold = useCallback((turnId: TurnId) => {
    setExpandedTurnIds((existing) => {
      const next = new Set(existing);
      if (next.has(turnId)) {
        next.delete(turnId);
      } else {
        next.add(turnId);
      }
      return next;
    });
  }, []);
  const onToggleWorkGroup = useCallback(
    (groupId: string, anchorElement?: HTMLElement) => {
      const anchorBottomBeforeToggle = anchorElement?.getBoundingClientRect().bottom ?? null;

      flushSync(() => {
        setExpandedWorkGroupIds((existing) => {
          const next = new Set(existing);
          if (next.has(groupId)) {
            next.delete(groupId);
          } else {
            next.add(groupId);
          }
          return next;
        });
      });

      if (anchorBottomBeforeToggle === null || !anchorElement) {
        return;
      }

      const delta = anchorElement.getBoundingClientRect().bottom - anchorBottomBeforeToggle;
      if (Math.abs(delta) < 0.5) {
        return;
      }

      const list = listRef.current;
      const currentScroll = list?.getState?.().scroll;
      if (list && typeof currentScroll === "number") {
        list.scrollToOffset({ offset: currentScroll + delta, animated: false });
      }
    },
    [listRef],
  );

  // An in-session interrupt leaves its turn expanded so the user keeps their
  // place; the next turn (or a reload, since this is local state) folds it.
  const previousLatestTurnRef = useRef(latestTurn);
  useEffect(() => {
    const previous = previousLatestTurnRef.current;
    previousLatestTurnRef.current = latestTurn;
    if (!latestTurn || previous?.turnId === undefined) {
      return;
    }
    if (latestTurn.turnId === previous.turnId) {
      if (previous.state === "running" && latestTurn.state === "interrupted") {
        setExpandedTurnIds((existing) => {
          const next = new Set(existing);
          next.add(latestTurn.turnId);
          return next;
        });
      }
      return;
    }
    setExpandedTurnIds((existing) => {
      if (!existing.has(previous.turnId)) {
        return existing;
      }
      const next = new Set(existing);
      next.delete(previous.turnId);
      return next;
    });
  }, [latestTurn]);

  const rawRows = useMemo(
    () =>
      deriveMessagesTimelineRows({
        timelineEntries,
        latestTurn,
        runningTurnId,
        expandedTurnIds,
        expandedWorkGroupIds,
        isWorking,
        activeTurnStartedAt,
        turnDiffSummaryByAssistantMessageId,
        revertTurnCountByUserMessageId,
        commanderName,
        hiddenTurnStarts,
      }),
    [
      commanderName,
      hiddenTurnStarts,
      timelineEntries,
      latestTurn,
      runningTurnId,
      expandedTurnIds,
      expandedWorkGroupIds,
      isWorking,
      activeTurnStartedAt,
      turnDiffSummaryByAssistantMessageId,
      revertTurnCountByUserMessageId,
    ],
  );
  const rowsForDisplay = useMemo(
    () =>
      workspaceContextEnabled ? rawRows : rawRows.filter((row) => row.kind !== "work-activity"),
    [rawRows, workspaceContextEnabled],
  );
  const rows = useStableRows(rowsForDisplay);

  // Jump to a search hit. LegendList only mounts rows near the viewport, so the
  // list must scroll to the target row index before the DOM highlight can find it.
  // Rerunning on `rows` covers messages that arrive after the thread opens. The
  // ref is keyed by request id, so each palette selection jumps once, including
  // a repeated selection of the same message.
  const handledFocusRequestIdRef = useRef<string | null>(null);
  const expandedForFocusRequestIdRef = useRef<string | null>(null);
  const cancelFocusHighlightRef = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelFocusHighlightRef.current?.(), []);
  useEffect(() => {
    if (!focusRequest || handledFocusRequestIdRef.current === focusRequest.requestId) {
      return;
    }
    const rowIndex = rows.findIndex(
      (row) => row.kind === "message" && row.message.id === focusRequest.messageId,
    );
    if (rowIndex < 0) {
      // The hit may sit inside a folded turn. Expand that turn once per request
      // so its row mounts; the rows change then reruns this effect.
      let targetTurnId: TurnId | null | undefined;
      for (const entry of timelineEntries) {
        if (entry.kind === "message" && entry.message.id === focusRequest.messageId) {
          targetTurnId = entry.message.turnId;
          break;
        }
      }
      if (targetTurnId && expandedForFocusRequestIdRef.current !== focusRequest.requestId) {
        expandedForFocusRequestIdRef.current = focusRequest.requestId;
        const turnId = targetTurnId;
        setExpandedTurnIds((previous) =>
          previous.has(turnId) ? previous : new Set([...previous, turnId]),
        );
      }
      return;
    }
    handledFocusRequestIdRef.current = focusRequest.requestId;
    // Selecting a hit is manual navigation: stop live-follow so the next stream
    // update does not scroll the selected message away.
    onManualNavigation();
    void listRef.current?.scrollToIndex({ index: rowIndex, animated: false, viewOffset: 24 });
    cancelFocusHighlightRef.current?.();
    cancelFocusHighlightRef.current = scrollToMessageWhenRendered(focusRequest.messageId);
  }, [focusRequest, listRef, onManualNavigation, rows, timelineEntries]);

  const minimapItems = useMemo(() => deriveTimelineMinimapItems(rows), [rows]);
  const [timelineViewportElement, setTimelineViewportElement] = useState<HTMLDivElement | null>(
    null,
  );

  const findHighlightOwner = useId();
  const findActiveMessageId = threadFindActive?.messageId ?? null;
  const findActiveOccurrence = threadFindActive?.occurrence ?? 0;
  // Identifies one navigation to one hit. Streaming and repaints keep it stable;
  // Next/Previous bump the reveal token so a repeated hit is revealed again.
  const findRevealKey =
    threadFindQuery.trim().length > 0 && findActiveMessageId !== null
      ? `${threadFindQuery}|${findActiveMessageId}|${findActiveOccurrence}|${threadFindRevealToken}`
      : null;
  const findScrollKeyRef = useRef<string | null>(null);
  const findRevealKeyRef = useRef<string | null>(null);
  const findExpandKeyRef = useRef<string | null>(null);
  // Per-message expansion record for user bodies the find bar revealed. Lives
  // here (not in the row) so it survives LegendList unmounting the row.
  const [findBodyStates] = useState(() => new Map<string, FindUserBodyState>());

  // A match inside a folded turn has no row to scroll to, so expand its turn
  // once per navigation. Keyed on the hit so a later manual collapse sticks.
  useEffect(() => {
    if (findRevealKey === null) {
      findExpandKeyRef.current = null;
      return;
    }
    if (findExpandKeyRef.current === findRevealKey) return;
    findExpandKeyRef.current = findRevealKey;
    if (rows.some((row) => row.kind === "message" && row.message.id === findActiveMessageId)) {
      return;
    }
    const entry = timelineEntries.find(
      (candidate) => candidate.kind === "message" && candidate.message.id === findActiveMessageId,
    );
    const turnId = entry?.kind === "message" ? entry.message.turnId : null;
    if (!turnId) return;
    setExpandedTurnIds((existing) => {
      if (existing.has(turnId)) return existing;
      return new Set(existing).add(turnId);
    });
  }, [findActiveMessageId, findRevealKey, rows, timelineEntries]);

  // Scroll the hit's message into the list. Keyed on query + hit + navigation
  // token so streaming row updates do not yank the viewport back while the
  // user is reading, but an explicit Next/Previous always re-reveals the hit.
  useEffect(() => {
    if (findRevealKey === null) {
      findScrollKeyRef.current = null;
      return;
    }
    if (findScrollKeyRef.current === findRevealKey) return;
    const index = rows.findIndex(
      (row) => row.kind === "message" && row.message.id === findActiveMessageId,
    );
    if (index === -1) return;
    findScrollKeyRef.current = findRevealKey;
    onManualNavigation();
    void listRef.current?.scrollToIndex({ index, animated: false, viewOffset: 24 });
  }, [findActiveMessageId, findRevealKey, rows, listRef, onManualNavigation]);

  // Paint highlights over whatever rows are mounted. LegendList mounts rows as
  // the user scrolls and as streaming grows the list, so repaint on any DOM
  // mutation inside the viewport, coalesced to one frame. Painting never
  // scrolls; the active hit is revealed only when the query or hit changes, so
  // streaming updates and manual scrolling are not overridden.
  useEffect(() => {
    if (!timelineViewportElement) return;
    if (threadFindQuery.trim().length === 0) {
      findRevealKeyRef.current = null;
      findBodyStates.clear();
      clearThreadFindHighlights(findHighlightOwner);
      return;
    }
    let frame: number | null = null;
    const paint = () => {
      frame = null;
      const allRanges: Range[] = [];
      let activeRange: Range | null = null;
      let activeInCollapsedBody = false;
      for (const element of timelineViewportElement.querySelectorAll<HTMLElement>(
        "[data-message-id]",
      )) {
        const ranges = collectThreadFindRanges(element, threadFindQuery);
        allRanges.push(...ranges);
        if (element.dataset.messageId === findActiveMessageId) {
          activeRange = ranges[findActiveOccurrence] ?? null;
          activeInCollapsedBody =
            element.querySelector('[data-user-message-collapsed="true"]') !== null;
        }
      }
      applyThreadFindHighlights(findHighlightOwner, allRanges, activeRange);
      // A match inside a clipped user body has no visible position yet. Skip the
      // reveal; the body's expansion flips its attribute, which repaints and reveals.
      if (activeRange && !activeInCollapsedBody && findRevealKey !== null) {
        if (findRevealKeyRef.current !== findRevealKey) {
          findRevealKeyRef.current = findRevealKey;
          revealThreadFindRange(activeRange);
        }
      }
    };
    const schedulePaint = () => {
      if (frame === null) frame = window.requestAnimationFrame(paint);
    };
    schedulePaint();
    const observer = new MutationObserver(schedulePaint);
    observer.observe(timelineViewportElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-user-message-collapsed"],
    });
    return () => {
      observer.disconnect();
      if (frame !== null) window.cancelAnimationFrame(frame);
    };
  }, [
    timelineViewportElement,
    threadFindQuery,
    findActiveMessageId,
    findActiveOccurrence,
    findRevealKey,
    findHighlightOwner,
    findBodyStates,
  ]);

  useEffect(() => () => clearThreadFindHighlights(findHighlightOwner), [findHighlightOwner]);
  const [minimapHasPersistentGutter, setMinimapHasPersistentGutter] = useState(false);
  const [minimapHitStripWidth, setMinimapHitStripWidth] = useState(0);
  const handleAnchorReady = useCallback(
    (info: { anchorIndex: number | undefined }) => {
      if (anchorMessageId !== null && info.anchorIndex !== undefined) {
        onAnchorReady(anchorMessageId, info.anchorIndex);
      }
    },
    [anchorMessageId, onAnchorReady],
  );
  const handleAnchorSizeChanged = useCallback(
    (size: number) => {
      if (anchorMessageId !== null) {
        onAnchorSizeChanged(anchorMessageId, size);
      }
    },
    [anchorMessageId, onAnchorSizeChanged],
  );
  const anchoredEndSpace = useMemo(() => {
    const config = resolveChatListAnchoredEndSpace(rows, anchorMessageId, (row) =>
      row.kind === "message" ? row.message.id : null,
    );
    return config
      ? { ...config, onReady: handleAnchorReady, onSizeChanged: handleAnchorSizeChanged }
      : undefined;
  }, [anchorMessageId, handleAnchorReady, handleAnchorSizeChanged, rows]);

  const handleScroll = useCallback(() => {
    const state = listRef.current?.getState?.();
    const isAtEnd = resolveTimelineIsAtEnd(state);
    if (isAtEnd !== undefined) {
      onIsAtEndChange(isAtEnd);
    }
    if (!state || minimapItems.length === 0) {
      return;
    }

    const scrollTop = state.scroll ?? 0;
    const scrollBottom = scrollTop + (state.scrollLength ?? 0);

    let firstInViewStrip: HTMLSpanElement | null = null;
    for (const item of minimapItems) {
      const strip = minimapStripMap.get(item.id);
      if (!strip) {
        continue;
      }

      const rowTop = resolveTimelineRowTop(state, item.rowIndex);
      const rowHeight = resolveTimelineRowHeight(state, item.rowIndex);
      const inView =
        rowTop !== null &&
        rowTop < scrollBottom &&
        rowTop + Math.max(1, rowHeight ?? 1) > scrollTop;

      strip.dataset.inView = inView ? "true" : "false";
      if (inView && firstInViewStrip === null) {
        firstInViewStrip = strip;
      }
    }

    // Follow the chat with the rail, but only nudge it when the highlighted tick
    // leaves the rail's visible area, and never while the pointer is on the rail.
    const scroller = minimapScrollRef.current;
    if (firstInViewStrip && scroller && !scroller.matches(":hover")) {
      keepTimelineMinimapStripVisible(scroller, firstInViewStrip);
    }
  }, [listRef, minimapItems, minimapStripMap, onIsAtEndChange]);

  useEffect(() => {
    const frame = requestAnimationFrame(handleScroll);
    return () => cancelAnimationFrame(frame);
  }, [handleScroll, rows.length]);

  useEffect(() => {
    if (!timelineViewportElement) {
      return;
    }

    const measure = () => {
      const viewportWidth = timelineViewportElement.getBoundingClientRect().width;
      const nextHasPersistentGutter = resolveTimelineMinimapHasPersistentGutter(viewportWidth);
      setMinimapHasPersistentGutter((current) =>
        current === nextHasPersistentGutter ? current : nextHasPersistentGutter,
      );
      setMinimapHitStripWidth(resolveTimelineMinimapHitStripWidth(viewportWidth));
    };

    const frame = requestAnimationFrame(measure);

    const observer = new ResizeObserver(measure);
    observer.observe(timelineViewportElement);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [timelineViewportElement, rows.length]);

  const sharedState = useMemo<TimelineRowSharedState>(
    () => ({
      timestampFormat,
      routeThreadKey,
      threadRef: workspaceContextEnabled ? parseScopedThreadKey(routeThreadKey) : null,
      workspaceContextEnabled,
      markdownCwd: workspaceContextEnabled ? markdownCwd : undefined,
      resolvedTheme,
      workspaceRoot: workspaceContextEnabled ? workspaceRoot : undefined,
      skills,
      streamingTextAnimation,
      activeThreadEnvironmentId: workspaceContextEnabled ? activeThreadEnvironmentId : null,
      onRevertUserMessage,
      onEditUserMessage,
      onImageExpand,
      onOpenTurnDiff,
      onToggleTurnFold,
      onToggleWorkGroup,
      findActiveMessageId,
      findRevealKey,
      findBodyStates,
    }),
    [
      timestampFormat,
      routeThreadKey,
      workspaceContextEnabled,
      markdownCwd,
      resolvedTheme,
      workspaceRoot,
      skills,
      streamingTextAnimation,
      activeThreadEnvironmentId,
      onRevertUserMessage,
      onEditUserMessage,
      onImageExpand,
      onOpenTurnDiff,
      onToggleTurnFold,
      onToggleWorkGroup,
      findActiveMessageId,
      findRevealKey,
      findBodyStates,
    ],
  );
  const activityState = useMemo<TimelineRowActivityState>(
    () => ({
      isWorking,
      isRevertingCheckpoint,
      activeTurnInProgress,
      retryableTurnId,
      isRetryingTurn,
      onRetryLastTurn,
    }),
    [
      activeTurnInProgress,
      isRevertingCheckpoint,
      isWorking,
      retryableTurnId,
      isRetryingTurn,
      onRetryLastTurn,
    ],
  );

  // Stable renderItem — no closure deps. Row components read shared state
  // from TimelineRowCtx, which propagates through LegendList's memo.
  const renderItem = useCallback(
    ({ item }: { item: MessagesTimelineRow }) => (
      <div className="mx-auto w-full min-w-0 max-w-3xl overflow-x-clip" data-timeline-root="true">
        <TimelineRowContent row={item} />
      </div>
    ),
    [],
  );

  if (rows.length === 0 && !isWorking) {
    if (hideEmptyPlaceholder) {
      return null;
    }
    return (
      <div className="flex h-full items-center justify-center">
        <p className="text-sm text-muted-foreground/30">
          Send a message to start the conversation.
        </p>
      </div>
    );
  }

  return (
    <TimelineRowCtx value={sharedState}>
      <TimelineRowActivityCtx value={activityState}>
        <div ref={setTimelineViewportElement} className="relative h-full min-h-0">
          <LegendList<MessagesTimelineRow>
            ref={listRef}
            data={rows}
            keyExtractor={keyExtractor}
            getItemType={getItemType}
            renderItem={renderItem}
            estimatedItemSize={90}
            initialScrollAtEnd
            {...(anchoredEndSpace ? { anchoredEndSpace } : {})}
            contentInsetEndAdjustment={contentInsetEndAdjustment}
            maintainScrollAtEnd={
              autoScrollThreads && !anchoredEndSpace
                ? {
                    animated: false,
                    on: {
                      dataChange: true,
                      itemLayout: true,
                      layout: true,
                    },
                  }
                : false
            }
            maintainVisibleContentPosition={{
              data: true,
              size: false,
            }}
            onScroll={handleScroll}
            onStartReached={onStartReached}
            onStartReachedThreshold={0.5}
            className="scrollbar-gutter-both h-full min-h-0 overflow-x-hidden overscroll-y-contain px-3 [overflow-anchor:none] sm:px-5"
            ListHeaderComponent={TIMELINE_LIST_HEADER}
            ListFooterComponent={TIMELINE_LIST_FOOTER}
          />
          <TimelineMinimap
            items={minimapItems}
            bottomInset={contentInsetEndAdjustment}
            hasPersistentGutter={minimapHasPersistentGutter}
            hitStripWidth={minimapHitStripWidth}
            scrollRef={minimapScrollRef}
            stripMap={minimapStripMap}
            onSelect={(item) => {
              onManualNavigation();
              void listRef.current?.scrollToIndex({
                index: item.rowIndex,
                animated: true,
                viewOffset: 24,
              });
            }}
          />
        </div>
      </TimelineRowActivityCtx>
    </TimelineRowCtx>
  );
});

function keyExtractor(item: MessagesTimelineRow) {
  return item.id;
}

function getItemType(item: MessagesTimelineRow) {
  return item.kind === "message" ? `message:${item.message.role}` : item.kind;
}

export interface TimelineMinimapItem {
  readonly id: string;
  readonly rowIndex: number;
  readonly userText: string | null;
  readonly assistantText: string | null;
}

interface TimelinePositionState {
  readonly contentLength?: number;
  readonly scroll?: number;
  readonly scrollLength?: number;
  readonly positionAtIndex?: (index: number) => number | undefined;
  readonly sizeAtIndex?: (index: number) => number | undefined;
}

export function deriveTimelineMinimapItems(
  rows: ReadonlyArray<MessagesTimelineRow>,
): TimelineMinimapItem[] {
  const items: TimelineMinimapItem[] = [];
  let currentItem: TimelineMinimapItem | null = null;
  let assistantText: string | null = null;

  const pushCurrentItem = () => {
    if (currentItem) {
      items.push({ ...currentItem, assistantText: compactMinimapPreview(assistantText) });
    }
  };

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    if (row?.kind !== "message") {
      continue;
    }

    if (row.message.role === "user") {
      pushCurrentItem();
      currentItem = {
        id: row.id,
        rowIndex: index,
        userText: compactMinimapPreview(row.message.text),
        assistantText: null,
      };
      assistantText = null;
    } else if (row.message.role === "assistant" && currentItem) {
      assistantText = row.message.text ?? null;
    }
  }

  pushCurrentItem();
  return items;
}

function compactMinimapPreview(text: string | null | undefined) {
  const compact = text?.replace(/\s+/g, " ").trim() ?? "";
  return compact.length > 0 ? compact : null;
}

function resolveTimelineRowTop(state: TimelinePositionState, rowIndex: number) {
  const top = state.positionAtIndex?.(rowIndex);
  return typeof top === "number" && Number.isFinite(top) ? top : null;
}

function resolveTimelineRowHeight(state: TimelinePositionState, rowIndex: number) {
  const height = state.sizeAtIndex?.(rowIndex);
  return typeof height === "number" && Number.isFinite(height) ? height : null;
}

function timelineMinimapEventTargetsPreview(target: EventTarget): boolean {
  return target instanceof Element && target.closest("[data-minimap-preview]") !== null;
}

/**
 * Scrolls the rail just enough to bring `strip` back inside its visible area,
 * leaving a small margin so the tick does not sit flush against an edge.
 */
function keepTimelineMinimapStripVisible(scroller: HTMLElement, strip: HTMLElement) {
  const margin = TIMELINE_MINIMAP_ITEM_SPACING * 2;
  const stripTop = strip.offsetTop;
  const stripBottom = stripTop + strip.offsetHeight;
  const visibleTop = scroller.scrollTop;
  const visibleBottom = visibleTop + scroller.clientHeight;

  if (stripTop < visibleTop + margin) {
    scroller.scrollTop = Math.max(0, stripTop - margin);
  } else if (stripBottom > visibleBottom - margin) {
    scroller.scrollTop = stripBottom - scroller.clientHeight + margin;
  }
}

function TimelineMinimap({
  bottomInset,
  hasPersistentGutter,
  hitStripWidth,
  items,
  scrollRef,
  stripMap,
  onSelect,
}: {
  bottomInset: number;
  hasPersistentGutter: boolean;
  hitStripWidth: number;
  items: ReadonlyArray<TimelineMinimapItem>;
  scrollRef: RefObject<HTMLDivElement | null>;
  stripMap: Map<string, HTMLSpanElement>;
  onSelect: (item: TimelineMinimapItem) => void;
}) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [railScrollTop, setRailScrollTop] = useState(0);
  const trackRef = useRef<HTMLDivElement | null>(null);

  const resolvedActiveIndex =
    activeIndex !== null && activeIndex < items.length ? activeIndex : null;
  const activeItem = resolvedActiveIndex === null ? null : (items[resolvedActiveIndex] ?? null);
  // Tooltip sits beside the active tick in the visible rail, so subtract the rail's scroll.
  const activeTickTop =
    resolvedActiveIndex === null
      ? 0
      : resolveTimelineMinimapTickOffsetPx(resolvedActiveIndex) - railScrollTop;
  const activeTooltipTranslate =
    resolvedActiveIndex === null
      ? "-50%"
      : resolvedActiveIndex === 0
        ? "0%"
        : resolvedActiveIndex === items.length - 1
          ? "-100%"
          : "-50%";

  const resolveActiveIndexFromPointer = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      // Measure the full track, not the visible button, so pointer positions map to
      // ticks correctly while the rail is scrolled.
      const rect = (trackRef.current ?? event.currentTarget).getBoundingClientRect();
      return resolveTimelineMinimapIndexFromPointer({
        itemCount: items.length,
        railTop: rect.top,
        railHeight: rect.height,
        pointerY: event.clientY,
      });
    },
    [items.length],
  );

  const updateActiveIndexFromPointer = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      const nextIndex = resolveActiveIndexFromPointer(event);
      setActiveIndex(nextIndex);
    },
    [resolveActiveIndexFromPointer],
  );

  const moveActiveIndex = useCallback(
    (delta: number) => {
      setActiveIndex((current) => {
        const base = current ?? 0;
        return Math.max(0, Math.min(items.length - 1, base + delta));
      });
    },
    [items.length],
  );

  if (items.length < TIMELINE_MINIMAP_MIN_ITEMS) {
    return null;
  }

  const safeBottomInset = Math.max(0, Math.ceil(bottomInset));

  return (
    <div
      className={cn(
        "group/minimap pointer-events-none absolute top-0 left-0 z-40 hidden w-18 [@media(pointer:fine)]:block",
        hasPersistentGutter
          ? "opacity-100"
          : "opacity-0 transition-opacity duration-150 hover:opacity-100 focus-within:opacity-100",
      )}
      data-testid="timeline-minimap"
      data-persistent-gutter={hasPersistentGutter ? "true" : "false"}
      style={{ bottom: safeBottomInset }}
    >
      <div className="relative h-full w-full select-none">
        <button
          aria-label={`Jump to message: ${activeItem?.userText ?? "User message"}`}
          className={cn(
            "absolute top-1/2 left-3 -translate-y-1/2 cursor-pointer bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
            // The strip is width-capped to the side gutter so it never overlays
            // the centered content column; with no usable gutter it goes inert.
            hitStripWidth > 0 ? "pointer-events-auto" : "pointer-events-none",
          )}
          onBlur={() => setActiveIndex(null)}
          onClick={(event) => {
            if (timelineMinimapEventTargetsPreview(event.target)) {
              return;
            }
            const nextIndex = resolveActiveIndexFromPointer(event);
            const nextItem = nextIndex === null ? null : (items[nextIndex] ?? null);
            if (nextItem) {
              onSelect(nextItem);
            }
            event.currentTarget.blur();
          }}
          onFocus={() => setActiveIndex((current) => current ?? 0)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              moveActiveIndex(1);
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              moveActiveIndex(-1);
            } else if (event.key === "Home") {
              event.preventDefault();
              setActiveIndex(0);
            } else if (event.key === "End") {
              event.preventDefault();
              setActiveIndex(items.length - 1);
            } else if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              if (activeItem) {
                onSelect(activeItem);
              }
            }
          }}
          onMouseLeave={() => setActiveIndex(null)}
          onMouseMove={updateActiveIndexFromPointer}
          onMouseDown={(event) => {
            if (timelineMinimapEventTargetsPreview(event.target)) {
              return;
            }
            event.preventDefault();
          }}
          style={{
            height: resolveTimelineMinimapHeightStyle(items.length),
            width: resolveTimelineMinimapInteractiveWidth(hitStripWidth, activeItem !== null),
          }}
          type="button"
        >
          <div
            className="absolute top-0 bottom-0 left-0 overflow-x-hidden overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            onScroll={(event) => setRailScrollTop(event.currentTarget.scrollTop)}
            ref={scrollRef}
            style={{ width: "max(100%, 1.5rem)" }}
          >
            <div
              className="relative w-full"
              ref={trackRef}
              style={{ height: resolveTimelineMinimapTrackHeightPx(items.length) }}
            >
              <div className="absolute top-0 left-3 h-full w-px bg-border/15" />
              {items.map((item, index) => {
                const top = `${resolveTimelineMinimapTopPercent(index, items.length)}%`;
                const activeDistance =
                  resolvedActiveIndex === null ? null : Math.abs(index - resolvedActiveIndex);
                return (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "pointer-events-none absolute left-0 h-0.5 -translate-y-1/2 rounded-full bg-muted-foreground/35 transition-[background-color,width] duration-150 data-[in-view=true]:bg-foreground/90",
                      activeDistance === 0
                        ? "w-6 bg-muted-foreground/75"
                        : activeDistance === 1
                          ? "w-4"
                          : activeDistance === 2
                            ? "w-2.5"
                            : "w-2",
                    )}
                    data-in-view="false"
                    data-minimap-strip
                    key={item.id}
                    ref={(node) => {
                      if (node) {
                        stripMap.set(item.id, node);
                      } else {
                        stripMap.delete(item.id);
                      }
                    }}
                    style={{ top }}
                  />
                );
              })}
            </div>
          </div>
          {activeItem ? (
            <span
              className="pointer-events-auto absolute left-8 w-80 cursor-text select-text"
              data-minimap-preview
              onMouseMove={(event) => event.stopPropagation()}
              style={{
                top: `${activeTickTop}px`,
                transform: `translateY(${activeTooltipTranslate})`,
              }}
            >
              <span className="block rounded-xl border border-border/70 bg-popover/95 p-3 text-left text-popover-foreground shadow-xl shadow-black/25 backdrop-blur">
                <span className="block max-w-full overflow-hidden text-ellipsis whitespace-nowrap text-sm font-medium leading-5">
                  {activeItem.userText ?? "User message"}
                </span>
                {activeItem.assistantText ? (
                  <span
                    className="mt-1 max-h-[3.75rem] overflow-hidden text-muted-foreground text-sm leading-5"
                    style={{
                      display: "-webkit-box",
                      WebkitBoxOrient: "vertical",
                      WebkitLineClamp: 3,
                    }}
                  >
                    {activeItem.assistantText}
                  </span>
                ) : null}
              </span>
            </span>
          ) : null}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// TimelineRowContent — the actual row component
// ---------------------------------------------------------------------------

type TimelineEntry = ReturnType<typeof deriveTimelineEntries>[number];
type TimelineMessage = Extract<TimelineEntry, { kind: "message" }>["message"];
type TimelineWorkEntry = Extract<
  MessagesTimelineRow,
  { kind: "work-activity" }
>["groupedEntries"][number];
type TimelineRow = MessagesTimelineRow;

const TimelineRowContent = memo(function TimelineRowContent({ row }: { row: TimelineRow }) {
  return (
    <div
      className={cn(
        // Commentary (non-terminal assistant) rows carry no metadata row, so
        // they sit closer to the work that follows them.
        (row.kind === "message" && row.message.role === "assistant" && !row.showAssistantMeta) ||
          row.kind === "work-activity"
          ? "pb-2"
          : "pb-4",
        row.kind === "message" && row.message.role === "assistant" ? "group/assistant" : null,
      )}
      data-timeline-row-id={row.id}
      data-timeline-row-kind={row.kind}
      data-message-id={row.kind === "message" ? row.message.id : undefined}
      data-message-role={row.kind === "message" ? row.message.role : undefined}
    >
      {row.kind === "work-activity" ? <WorkActivityTimelineRow row={row} /> : null}
      {row.kind === "turn-fold" ? <TurnFoldTimelineRow row={row} /> : null}
      {row.kind === "message" && row.message.role === "user" ? <UserTimelineRow row={row} /> : null}
      {row.kind === "message" && row.message.role === "assistant" ? (
        <AssistantTimelineRow row={row} />
      ) : null}
      {row.kind === "proposed-plan" ? <ProposedPlanTimelineRow row={row} /> : null}
      {row.kind === "agent-status" ? <AgentStatusTimelineRow row={row} /> : null}
      {row.kind === "continued-working" ? <ContinuedWorkingTimelineRow row={row} /> : null}
      {row.kind === "working" ? <WorkingTimelineRow row={row} /> : null}
    </div>
  );
});

function UserTimelineRow({ row }: { row: Extract<TimelineRow, { kind: "message" }> }) {
  const ctx = use(TimelineRowCtx);
  const userImages = row.message.attachments ?? [];
  const displayedUserMessage = deriveDisplayedUserMessageState(row.message.text);
  const agentAttribution = parseAgentThreadAttribution(row.message.text);
  const terminalContexts = ctx.workspaceContextEnabled ? displayedUserMessage.contexts : [];
  const previewAnnotations: ParsedPreviewAnnotation[] = [];
  let visibleText = agentAttribution?.message ?? displayedUserMessage.visibleText;
  if (ctx.workspaceContextEnabled) {
    while (true) {
      const extracted = extractTrailingPreviewAnnotation(visibleText);
      if (!extracted.annotation) break;
      previewAnnotations.unshift(extracted.annotation);
      visibleText = extracted.promptText;
    }
  }
  const elementContextState = ctx.workspaceContextEnabled
    ? extractTrailingElementContexts(visibleText)
    : { contexts: [], promptText: visibleText };
  const elementContexts = ctx.workspaceContextEnabled
    ? [...displayedUserMessage.elementContexts, ...elementContextState.contexts]
    : [];
  type UserAttachment = NonNullable<TimelineMessage["attachments"]>[number];
  const userImageAttachments = userImages.filter(
    (attachment): attachment is Extract<UserAttachment, { type: "image" }> =>
      attachment.type === "image",
  );
  const userFileAttachments = userImages.filter(
    (attachment): attachment is Exclude<UserAttachment, { type: "image" }> =>
      attachment.type !== "image",
  );
  const previewImages = ctx.workspaceContextEnabled
    ? userImageAttachments.filter((image) => image.name.startsWith("preview-annotation-"))
    : [];
  const regularImages = userImageAttachments.filter(
    (image) => !image.name.startsWith("preview-annotation-"),
  );
  const canRevertAgentWork = ctx.workspaceContextEnabled && typeof row.revertTurnCount === "number";

  return (
    <div className="group flex flex-col items-end gap-1">
      {row.message.isSteered ? (
        <div className="flex w-full max-w-[80%] items-center justify-end gap-1 pe-1 text-[11px] font-medium text-muted-foreground">
          <span aria-hidden="true">↳</span>
          <span>Steered</span>
        </div>
      ) : null}
      <div className="relative max-w-[80%] rounded-2xl border border-border bg-secondary px-3.5 py-3 shadow-(--surface-highlight)">
        {agentAttribution ? (
          <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
            <MessagesSquareIcon className="size-3.5" aria-hidden="true" />
            <span>Sparky from another chat</span>
            <span aria-hidden="true">·</span>
            <span className="max-w-[15rem] truncate" title={agentAttribution.threadId}>
              {agentAttribution.threadId}
            </span>
          </div>
        ) : null}
        {regularImages.length > 0 && (
          <div className="mb-2 grid max-w-[420px] grid-cols-2 gap-2">
            {regularImages.map((image) => (
              <div
                key={image.id}
                className="overflow-hidden rounded-lg border border-border/80 bg-background/70"
              >
                {image.previewUrl ? (
                  <button
                    type="button"
                    className="h-full w-full cursor-zoom-in"
                    aria-label={`Preview ${image.name}`}
                    onClick={() => {
                      const preview = buildExpandedImagePreview(regularImages, image.id);
                      if (!preview) return;
                      ctx.onImageExpand(preview);
                    }}
                  >
                    <img
                      src={image.previewUrl}
                      alt={image.name}
                      className="block h-auto max-h-[220px] w-full object-cover"
                    />
                  </button>
                ) : (
                  <div className="flex min-h-[72px] items-center justify-center px-2 py-3 text-center text-[11px] text-muted-foreground/70">
                    {image.name}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        {userFileAttachments.length > 0 && (
          <div className="mb-2 flex max-w-[420px] flex-wrap gap-1.5">
            {userFileAttachments.map((attachment) => {
              const isFolder = attachment.type === "folder";
              const label = isFolder ? attachment.path : attachment.name;
              return (
                <span
                  key={attachment.id}
                  className={`${CHAT_INLINE_CHIP_CLASS_NAME} max-w-full`}
                  title={
                    isFolder
                      ? attachment.path
                      : `${attachment.name} (${formatAttachmentSize(attachment.sizeBytes)})`
                  }
                  data-chat-attachment-kind={attachment.type}
                >
                  <PierreEntryIcon
                    pathValue={label}
                    kind={isFolder ? "directory" : "file"}
                    theme={ctx.resolvedTheme}
                    className={COMPOSER_INLINE_CHIP_ICON_CLASS_NAME}
                  />
                  <span className={CHAT_INLINE_CHIP_LABEL_CLASS_NAME}>{label}</span>
                </span>
              );
            })}
          </div>
        )}
        {previewAnnotations.map((annotation, index) => (
          <UserMessagePreviewAnnotationCard
            key={annotation.id}
            annotation={annotation}
            image={previewImages[index] ?? null}
          />
        ))}
        {elementContexts.length > 0 ? (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {elementContexts.map((context) => (
              <UserMessageElementContextChip
                key={`${context.header}:${context.body}`}
                context={context}
              />
            ))}
          </div>
        ) : null}
        <CollapsibleUserMessageBody
          text={elementContextState.promptText}
          terminalContexts={terminalContexts}
          skills={ctx.skills}
          markdownCwd={ctx.markdownCwd}
          findExpandKey={ctx.findActiveMessageId === row.message.id ? ctx.findRevealKey : null}
          findExpandMessageId={row.message.id}
          findBodyStates={ctx.findBodyStates}
        />
      </div>
      <div className="flex w-full max-w-[80%] items-center justify-end pe-1 text-xs tabular-nums opacity-0 transition-opacity duration-200 focus-within:opacity-100 group-hover:opacity-100">
        <div className="flex shrink-0 items-center gap-2">
          <Tooltip>
            <TooltipTrigger render={<p className="text-muted-foreground text-xs tabular-nums" />}>
              {formatShortTimestamp(row.message.createdAt, ctx.timestampFormat)}
            </TooltipTrigger>
            <TooltipPopup>
              {formatChatTimestampTooltip(row.message.createdAt, ctx.timestampFormat)}
            </TooltipPopup>
          </Tooltip>
          <div className="flex items-center gap-0.5">
            {canRevertAgentWork && <RevertUserMessageButton messageId={row.message.id} />}
            {canRevertAgentWork && ctx.onEditUserMessage ? (
              <EditUserMessageButton messageId={row.message.id} />
            ) : null}
            {displayedUserMessage.copyText && (
              <MessageCopyButton text={displayedUserMessage.copyText} variant="ghost" />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function RevertUserMessageButton({ messageId }: { messageId: MessageId }) {
  const ctx = use(TimelineRowCtx);
  const activity = use(TimelineRowActivityCtx);

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={activity.isRevertingCheckpoint || activity.isWorking}
            onClick={() => ctx.onRevertUserMessage(messageId)}
            aria-label="Revert to this message"
          />
        }
      >
        <Undo2Icon className="size-3" />
      </TooltipTrigger>
      <TooltipPopup side="top">Revert to this message</TooltipPopup>
    </Tooltip>
  );
}

function EditUserMessageButton({ messageId }: { messageId: MessageId }) {
  const ctx = use(TimelineRowCtx);
  const activity = use(TimelineRowActivityCtx);

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={activity.isRevertingCheckpoint || activity.isWorking}
            onClick={() => ctx.onEditUserMessage?.(messageId)}
            aria-label="Edit and resend this message"
          />
        }
      >
        <PencilIcon className="size-3" />
      </TooltipTrigger>
      <TooltipPopup side="top">Edit and resend</TooltipPopup>
    </Tooltip>
  );
}

function TurnFoldTimelineRow({ row }: { row: Extract<TimelineRow, { kind: "turn-fold" }> }) {
  const ctx = use(TimelineRowCtx);
  const Icon = row.expanded ? ChevronDownIcon : ChevronRightIcon;

  return (
    <div className="border-b border-border/60 pb-2 pt-1">
      <button
        type="button"
        aria-expanded={row.expanded}
        data-scroll-anchor-ignore
        onClick={() => ctx.onToggleTurnFold(row.turnId)}
        className="flex cursor-pointer select-none items-center gap-1 rounded-md px-1 text-xs text-muted-foreground tabular-nums transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
      >
        <span>{row.label}</span>
        <Icon className="size-3.5" />
      </button>
    </div>
  );
}

function AssistantTimelineRow({ row }: { row: Extract<TimelineRow, { kind: "message" }> }) {
  const ctx = use(TimelineRowCtx);
  const messageText = row.message.text || (row.message.streaming ? "" : "(empty response)");
  const displayedMessageText = usePacedStreamingText(messageText, row.message.streaming);
  const streamingTailStart = useStreamingTailStart(displayedMessageText, row.message.streaming);

  return (
    <>
      <div className="relative min-w-0 px-1 py-0.5">
        <ChatMarkdown
          text={displayedMessageText}
          cwd={ctx.markdownCwd}
          threadRef={ctx.threadRef ?? undefined}
          isStreaming={Boolean(row.message.streaming)}
          streamingTailStart={streamingTailStart}
          streamingTextAnimation={ctx.streamingTextAnimation}
          skills={ctx.skills}
        />
        <AssistantChangedFilesSection
          turnSummary={ctx.workspaceContextEnabled ? row.assistantTurnDiffSummary : undefined}
          resolvedTheme={ctx.resolvedTheme}
          onOpenTurnDiff={ctx.onOpenTurnDiff}
        />
        {row.showAssistantMeta ? (
          <div className="mt-1.5 flex items-center gap-1 text-xs tabular-nums opacity-0 transition-opacity duration-200 focus-within:opacity-100 group-hover/assistant:opacity-100">
            <AssistantCopyButton row={row} />
            {!row.message.streaming && (
              <Tooltip>
                <TooltipTrigger
                  render={<p className="text-muted-foreground text-xs tabular-nums" />}
                >
                  {formatShortTimestamp(row.message.updatedAt, ctx.timestampFormat)}
                </TooltipTrigger>
                <TooltipPopup>
                  {formatChatTimestampTooltip(row.message.updatedAt, ctx.timestampFormat)}
                </TooltipPopup>
              </Tooltip>
            )}
          </div>
        ) : null}
        {row.visualReplyEntries?.map((entry) => (
          <HtmlRenderCard key={entry.id} toolData={entry.toolData} appearance={ctx.resolvedTheme} />
        ))}
      </div>
    </>
  );
}

function usePacedStreamingText(text: string, isStreaming: boolean): string {
  const [displayedText, setDisplayedText] = useState(text);
  const latestTextRef = useRef(text);
  const displayedTextRef = useRef(text);
  const lastFlushAtRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  latestTextRef.current = text;

  useEffect(() => {
    if (!isStreaming) {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      displayedTextRef.current = text;
      setDisplayedText(text);
      return;
    }
    if (text === displayedTextRef.current || timerRef.current !== null) {
      return;
    }

    const delay = resolveStreamingMarkdownFlushDelay(lastFlushAtRef.current, performance.now());
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      lastFlushAtRef.current = performance.now();
      const nextText = latestTextRef.current;
      displayedTextRef.current = nextText;
      setDisplayedText(nextText);
    }, delay);
  }, [isStreaming, text]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    },
    [],
  );

  return isStreaming ? displayedText : text;
}

function useStreamingTailStart(text: string, isStreaming: boolean): number {
  const previousTextRef = useRef(isStreaming ? "" : text);
  const wasStreamingRef = useRef(isStreaming);
  const lastTailRef = useRef<{ text: string; tailStart: number } | null>(null);
  const previousText = previousTextRef.current;
  const shouldAnimate = isStreaming || wasStreamingRef.current;
  // Re-renders that do not change the text (timeline updates from unrelated live
  // events) must keep the current animated tail. Recomputing it would strip the
  // animated spans back to plain text mid-fade and remount them.
  const lastTail = lastTailRef.current;
  let tailStart: number;
  if (!shouldAnimate) {
    tailStart = text.length;
  } else if (text === previousText && lastTail?.text === text) {
    tailStart = lastTail.tailStart;
  } else {
    tailStart = text.startsWith(previousText) ? previousText.length : text.length;
  }

  useEffect(() => {
    previousTextRef.current = text;
    wasStreamingRef.current = isStreaming;
    lastTailRef.current = { text, tailStart };
  }, [isStreaming, tailStart, text]);

  return tailStart;
}

function AssistantCopyButton({ row }: { row: Extract<TimelineRow, { kind: "message" }> }) {
  const assistantCopyState = resolveAssistantMessageCopyState({
    text: row.message.text ?? null,
    showCopyButton: row.showAssistantCopyButton,
    streaming: row.assistantCopyStreaming,
  });

  if (!assistantCopyState.visible) {
    return null;
  }

  const copyText = assistantCopyState.text ?? "";
  return (
    <>
      <MessageCopyButton text={copyText} variant="ghost" />
      <MessageReadAloudButton text={copyText} variant="ghost" />
    </>
  );
}

function ProposedPlanTimelineRow({
  row,
}: {
  row: Extract<TimelineRow, { kind: "proposed-plan" }>;
}) {
  const ctx = use(TimelineRowCtx);

  return (
    <div className="min-w-0 px-1 py-0.5">
      <ProposedPlanCard
        planMarkdown={row.proposedPlan.planMarkdown}
        environmentId={ctx.activeThreadEnvironmentId}
        threadRef={ctx.threadRef ?? undefined}
        cwd={ctx.markdownCwd}
        workspaceRoot={ctx.workspaceRoot}
      />
    </div>
  );
}

function AgentStatusTimelineRow({ row }: { row: Extract<TimelineRow, { kind: "agent-status" }> }) {
  const isError = row.tone === "error";
  return (
    <div className="min-w-0 px-1 py-0.5">
      <div
        role="status"
        className={cn(
          "rounded-md border px-2.5 py-1.5 text-xs",
          isError ? "border-destructive/40 text-destructive" : "border-border/60 text-muted-foreground",
        )}
      >
        <div className={isError ? undefined : "text-foreground/90"}>{row.label}</div>
        {row.detail ? (
          <div className="mt-1 whitespace-pre-wrap break-words text-muted-foreground">{row.detail}</div>
        ) : null}
      </div>
    </div>
  );
}

// System handwriting faces only; the app loads no web fonts. Falls back to cursive.
const CONTINUED_WORKING_HANDWRITING_FONT =
  '"Segoe Print", "Bradley Hand", "Comic Sans MS", cursive';

/**
 * Hand-drawn divider between a Commander's settled turn and the turn an agent
 * notification restarted. The box has a fixed height, and only transform and
 * opacity animate, so its appearance never reflows the streaming text above it.
 * Colour comes from the theme token, so light, dark and accent settings apply.
 */
function ContinuedWorkingTimelineRow({
  row,
}: {
  row: Extract<TimelineRow, { kind: "continued-working" }>;
}) {
  const label = `${row.commanderName} continued working`;
  const rule = "h-[1.5px] flex-1 rounded-full bg-current motion-safe:animate-continued-working-rule";
  return (
    <div
      role="separator"
      aria-label={label}
      className={cn("flex h-9 items-center gap-3 px-1", CONTINUED_WORKING_DIVIDER_TONE_CLASS)}
    >
      <span className={cn(rule, "origin-right")} />
      {/* The name truncates on its own so the "continued working" suffix always stays visible. */}
      <span
        className="flex min-w-0 max-w-[70%] items-baseline whitespace-nowrap text-[15px] leading-none motion-safe:animate-continued-working-label"
        style={{ fontFamily: CONTINUED_WORKING_HANDWRITING_FONT }}
        aria-hidden="true"
      >
        <span className="min-w-0 truncate">{row.commanderName}</span>
        <span className="shrink-0">&nbsp;continued working</span>
      </span>
      <span className={cn(rule, "origin-left")} />
    </div>
  );
}

function WorkingTimelineRow({ row }: { row: Extract<TimelineRow, { kind: "working" }> }) {
  return (
    <div className="py-0.5 pl-1.5">
      <div className="flex items-center gap-2 pt-1 text-[11px] text-muted-foreground/70 tabular-nums">
        <span className="inline-flex items-center gap-[3px]">
          <span className="h-1 w-1 rounded-full bg-muted-foreground/30 animate-status-pulse" />
          <span className="h-1 w-1 rounded-full bg-muted-foreground/30 animate-status-pulse [animation-delay:200ms]" />
          <span className="h-1 w-1 rounded-full bg-muted-foreground/30 animate-status-pulse [animation-delay:400ms]" />
        </span>
        <span>
          {row.createdAt ? (
            <>
              Working for <WorkingTimer createdAt={row.createdAt} />
            </>
          ) : (
            "Working..."
          )}
        </span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Self-ticking labels — update their own text nodes so elapsed-time display
// does not create a React commit every second while a response is streaming.
// ---------------------------------------------------------------------------

/** Live "Working for Xs" label. */
function WorkingTimer({ createdAt }: { createdAt: string }) {
  const textRef = useRef<HTMLSpanElement>(null);
  const initialText = formatWorkingTimerNow(createdAt);

  useEffect(() => {
    const updateText = () => {
      if (textRef.current) {
        textRef.current.textContent = formatWorkingTimerNow(createdAt);
      }
    };
    updateText();
    const id = setInterval(updateText, 1000);
    return () => clearInterval(id);
  }, [createdAt]);

  return (
    <span ref={textRef} className="tabular-nums">
      {initialText}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Extracted row sections — own their state / store subscriptions so changes
// re-render only the affected row, not the entire list.
// ---------------------------------------------------------------------------

/**
 * One status line per run of agent work. While a tool call is running the line
 * says what the agent is doing, with a shimmer; once the work settles it shows
 * a plain summary. Clicking it lists every tool call in the run.
 */
const WorkActivityTimelineRow = memo(function WorkActivityTimelineRow({
  row,
}: {
  row: Extract<MessagesTimelineRow, { kind: "work-activity" }>;
}) {
  const { workspaceRoot, onToggleWorkGroup } = use(TimelineRowCtx);
  const { activeEntry, groupedEntries } = row;
  const latestEntry = activeEntry ?? groupedEntries.at(-1);
  if (!latestEntry) return null;
  const callCountLabel =
    groupedEntries.length === 1 ? "1 tool call" : `${groupedEntries.length} tool calls`;
  const statusText = activeEntry
    ? workActivityStatusText(activeEntry, workspaceRoot)
    : (row.summary ?? callCountLabel);

  return (
    <section className="-mx-1 px-1 py-0.5" aria-label="Agent activity">
      <button
        type="button"
        className="flex w-full cursor-pointer select-none items-center gap-1.5 rounded-md px-0.5 py-0.5 text-left transition-colors hover:bg-accent/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
        aria-expanded={row.expanded}
        aria-label={`${statusText}. ${row.expanded ? "Hide" : "Show"} ${callCountLabel}`}
        // Anchor on the status line itself so the list opens below it in place.
        onClick={(event) => onToggleWorkGroup(row.groupId, event.currentTarget)}
      >
        <span className="flex size-6 shrink-0 items-center justify-center text-muted-foreground/65">
          <WorkEntryIconSvg
            name={workEntryIconName(latestEntry)}
            className="block size-4 shrink-0 stroke-[1.8] opacity-80"
          />
        </span>
        <span className="min-w-0 flex-1 overflow-hidden">
          <span
            key={activeEntry?.id ?? "settled"}
            className={cn(
              "block truncate text-sm leading-5",
              activeEntry
                ? "tool-activity-live font-medium"
                : "font-medium text-muted-foreground/80",
            )}
          >
            {statusText}
          </span>
        </span>
        <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground/55">
          <ChevronDownIcon
            className={cn(
              "size-3 shrink-0 opacity-70 transition-transform duration-200",
              row.expanded && "rotate-180",
            )}
            aria-hidden
          />
        </span>
      </button>
      {row.expanded ? (
        <div className="mt-0.5 space-y-px" aria-label={callCountLabel}>
          {groupedEntries.map((workEntry) => (
            <SimpleWorkEntryRow
              key={workEntry.id}
              workEntry={workEntry}
              workspaceRoot={workspaceRoot}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
});

const INLINE_CHANGED_FILES_LIMIT = 3;

const AssistantChangedFilesSection = memo(function AssistantChangedFilesSection({
  turnSummary,
  resolvedTheme,
  onOpenTurnDiff,
}: {
  turnSummary: TurnDiffSummary | undefined;
  resolvedTheme: "light" | "dark";
  onOpenTurnDiff: (turnId: TurnId, filePath?: string) => void;
}) {
  if (!turnSummary) return null;
  const checkpointFiles = turnSummary.files;
  if (checkpointFiles.length === 0) return null;

  const inlineFiles = checkpointFiles.slice(0, INLINE_CHANGED_FILES_LIMIT);
  const summaryStat = summarizeTurnDiffStats(checkpointFiles);
  const changedFilesLabel = `${checkpointFiles.length} changed file${checkpointFiles.length === 1 ? "" : "s"}`;

  return (
    <div className="mt-4 rounded-2xl border border-input bg-background p-2 pt-4 shadow-xs/5 not-dark:bg-clip-padding dark:bg-input/32">
      <div className="sticky top-2 z-10 mb-3 flex items-center justify-between gap-2 bg-background px-2 before:absolute before:inset-x-0 before:-top-4 before:h-4 before:bg-background before:content-[''] dark:bg-[color-mix(in_srgb,var(--foreground)_2.5%,var(--background))] dark:before:bg-[color-mix(in_srgb,var(--foreground)_2.5%,var(--background))]">
        <p className="flex items-center gap-1 whitespace-nowrap font-medium text-foreground text-xs leading-4">
          <span>{changedFilesLabel}</span>
          {hasNonZeroStat(summaryStat) && (
            <DiffStatLabel
              additions={summaryStat.additions}
              className="text-xs leading-4"
              deletions={summaryStat.deletions}
              layout="inline"
            />
          )}
        </p>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                size="icon-xs"
                variant="outline"
                className="!size-[22px]"
                aria-label={`View all ${changedFilesLabel} in diff panel`}
                data-scroll-anchor-ignore
                onClick={() => onOpenTurnDiff(turnSummary.turnId)}
              />
            }
          >
            <Maximize2Icon className="size-3" />
          </TooltipTrigger>
          <TooltipPopup side="top">View all files in diff panel</TooltipPopup>
        </Tooltip>
      </div>
      <ChangedFilesTree
        key={`changed-files-tree:${turnSummary.turnId}`}
        turnId={turnSummary.turnId}
        files={inlineFiles}
        allDirectoriesExpanded
        resolvedTheme={resolvedTheme}
        onOpenTurnDiff={onOpenTurnDiff}
      />
    </div>
  );
});

// ---------------------------------------------------------------------------
// Leaf components
// ---------------------------------------------------------------------------

const UserMessageTerminalContextInlineLabel = memo(
  function UserMessageTerminalContextInlineLabel(props: { context: ParsedTerminalContextEntry }) {
    const tooltipText =
      props.context.body.length > 0
        ? `${props.context.header}\n${props.context.body}`
        : props.context.header;

    return <TerminalContextInlineChip label={props.context.header} tooltipText={tooltipText} />;
  },
);

const UserMessageElementContextChip = memo(function UserMessageElementContextChip(props: {
  context: ParsedElementContextEntry;
}) {
  const tooltipText = props.context.body
    ? `${props.context.header}\n${props.context.body}`
    : props.context.header;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span className="inline-flex max-w-full items-center gap-1 rounded-md border border-border/70 bg-background/70 px-1.5 py-0.5 text-xs text-foreground/85">
            <MousePointerClickIcon className="size-3 shrink-0" />
            <span className="truncate">{props.context.header}</span>
          </span>
        }
      />
      <TooltipPopup side="top" className="max-w-96 whitespace-pre-wrap leading-tight">
        {tooltipText}
      </TooltipPopup>
    </Tooltip>
  );
});

type UserImageAttachment = Extract<
  NonNullable<TimelineMessage["attachments"]>[number],
  { type: "image" }
>;

function UserMessagePreviewAnnotationCard(props: {
  annotation: ParsedPreviewAnnotation;
  image: UserImageAttachment | null;
}) {
  const ctx = use(TimelineRowCtx);
  return (
    <div className="mb-2 flex max-w-full items-center overflow-hidden rounded-lg border border-border/70 bg-background/70">
      {props.image?.previewUrl ? (
        <button
          type="button"
          className="size-14 shrink-0 cursor-zoom-in overflow-hidden border-r border-border/70 bg-muted"
          aria-label={`Preview ${props.image.name}`}
          onClick={() => {
            if (!props.image) return;
            const preview = buildExpandedImagePreview([props.image], props.image.id);
            if (preview) ctx.onImageExpand(preview);
          }}
        >
          <img
            src={props.image.previewUrl}
            alt="Annotated preview crop"
            className="size-full object-cover"
          />
        </button>
      ) : null}
      <div className="min-w-0 px-2.5 py-2">
        {props.annotation.comment ? (
          <div className="max-w-80 truncate text-xs font-medium text-foreground/90">
            {props.annotation.comment}
          </div>
        ) : null}
        <div
          className={cn(
            "flex items-center gap-2 text-[10px] text-muted-foreground",
            props.annotation.comment && "mt-1",
          )}
        >
          {props.annotation.targetSummary ? (
            <span className="truncate">{props.annotation.targetSummary}</span>
          ) : null}
          {props.annotation.styleChanges.length > 0 ? (
            <span className="inline-flex shrink-0 items-center gap-1">
              <PaintbrushIcon className="size-3" />
              {props.annotation.styleChanges.length}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

const MAX_COLLAPSED_USER_MESSAGE_LINES = 8;
const MAX_COLLAPSED_USER_MESSAGE_LENGTH = 600;
const COLLAPSED_USER_MESSAGE_FADE_HEIGHT_REM = 1.75;
const COLLAPSED_USER_MESSAGE_FADE_MASK = `linear-gradient(to bottom, black calc(100% - ${COLLAPSED_USER_MESSAGE_FADE_HEIGHT_REM}rem), transparent)`;

function shouldCollapseUserMessage(text: string): boolean {
  if (text.trim().length === 0) {
    return false;
  }

  return (
    text.length > MAX_COLLAPSED_USER_MESSAGE_LENGTH ||
    text.split("\n").length > MAX_COLLAPSED_USER_MESSAGE_LINES
  );
}

const CollapsibleUserMessageBody = memo(function CollapsibleUserMessageBody(props: {
  text: string;
  terminalContexts: ParsedTerminalContextEntry[];
  skills: ReadonlyArray<Pick<ServerProviderSkill, "name" | "displayName">>;
  markdownCwd: string | undefined;
  footer?: ReactNode;
  /** Set while a find hit lives in this body; expands it once per hit. */
  findExpandKey?: string | null;
  findExpandMessageId?: string;
  /** Timeline-owned expansion record; survives this row unmounting. */
  findBodyStates?: Map<string, FindUserBodyState>;
}) {
  const { findExpandKey, findExpandMessageId, findBodyStates } = props;
  // A remounted row restores its recorded state, so a manual collapse made on
  // the current hit sticks. A new hit has a new key and expands once.
  const [expanded, setExpandedState] = useState(() => {
    if (!findExpandKey || findExpandMessageId === undefined || !findBodyStates) return false;
    const recorded = findBodyStates.get(findExpandMessageId);
    return recorded?.hitKey === findExpandKey ? recorded.expanded : false;
  });
  const setExpanded = useCallback(
    (next: boolean) => {
      setExpandedState(next);
      if (findExpandMessageId === undefined || !findBodyStates) return;
      const recorded = findBodyStates.get(findExpandMessageId);
      if (recorded) findBodyStates.set(findExpandMessageId, { ...recorded, expanded: next });
    },
    [findBodyStates, findExpandMessageId],
  );
  useEffect(() => {
    if (!findExpandKey || findExpandMessageId === undefined || !findBodyStates) return;
    if (findBodyStates.get(findExpandMessageId)?.hitKey === findExpandKey) return;
    findBodyStates.set(findExpandMessageId, { hitKey: findExpandKey, expanded: true });
    setExpandedState(true);
  }, [findExpandKey, findExpandMessageId, findBodyStates]);
  const hasVisibleBody = props.text.trim().length > 0 || props.terminalContexts.length > 0;
  const canCollapse = hasVisibleBody && shouldCollapseUserMessage(props.text);
  const isCollapsed = canCollapse && !expanded;

  return (
    <div>
      {hasVisibleBody ? (
        <div
          className={cn("relative", isCollapsed && "max-h-44 overflow-hidden")}
          data-user-message-body="true"
          data-user-message-collapsed={isCollapsed ? "true" : "false"}
          data-user-message-collapsible={canCollapse ? "true" : "false"}
          data-user-message-fade={isCollapsed ? "true" : "false"}
          style={
            isCollapsed
              ? {
                  WebkitMaskImage: COLLAPSED_USER_MESSAGE_FADE_MASK,
                  maskImage: COLLAPSED_USER_MESSAGE_FADE_MASK,
                }
              : undefined
          }
        >
          <UserMessageBody
            text={props.text}
            terminalContexts={props.terminalContexts}
            skills={props.skills}
            markdownCwd={props.markdownCwd}
          />
        </div>
      ) : null}
      {canCollapse || props.footer ? (
        <div
          className={cn(
            "mt-1.5 flex items-center gap-2",
            canCollapse && props.footer ? "justify-between" : "justify-end",
          )}
          data-user-message-footer="true"
        >
          {canCollapse ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              aria-expanded={expanded}
              data-scroll-anchor-ignore
              onClick={() => setExpanded(!expanded)}
              className="-ml-1 h-6 rounded-md px-1.5 text-xs text-muted-foreground/72 hover:bg-muted/55 hover:text-foreground/85"
            >
              {expanded ? "Show less" : "Show full message"}
            </Button>
          ) : null}
          {props.footer ? (
            <div className="ml-auto flex items-center gap-2">{props.footer}</div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
});

function PluginMentionChip({ pluginId }: { pluginId: PluginId }) {
  const plugin = getPluginById(pluginId);
  if (!plugin) return null;
  return (
    <span
      className="mx-0.5 inline-flex items-center gap-1 rounded-md border border-border/70 bg-muted/70 px-1.5 py-0.5 align-baseline text-xs font-medium text-foreground"
      title={plugin.description}
      data-message-plugin-chip="true"
    >
      <PluginLogo pluginId={plugin.id} className="size-3.5" />
      <span>{plugin.name}</span>
    </span>
  );
}

const UserMessageBody = memo(function UserMessageBody(props: {
  text: string;
  terminalContexts: ParsedTerminalContextEntry[];
  skills: ReadonlyArray<Pick<ServerProviderSkill, "name" | "displayName">>;
  markdownCwd: string | undefined;
}) {
  const ctx = use(TimelineRowCtx);
  const renderInlineMarkdownSegment = (text: string, key: string) => {
    const leadingWhitespace = /^\s+/.exec(text)?.[0] ?? "";
    const textWithoutLeadingWhitespace = text.slice(leadingWhitespace.length);
    const trailingWhitespace = /\s+$/.exec(textWithoutLeadingWhitespace)?.[0] ?? "";
    const content = textWithoutLeadingWhitespace.slice(
      0,
      textWithoutLeadingWhitespace.length - trailingWhitespace.length,
    );

    return (
      <Fragment key={key}>
        {leadingWhitespace ? <span aria-hidden="true">{leadingWhitespace}</span> : null}
        {content ? (
          <ChatMarkdown
            text={content}
            cwd={props.markdownCwd}
            threadRef={ctx.threadRef ?? undefined}
            skills={props.skills}
            className="text-foreground"
            lineBreaks
          />
        ) : null}
        {trailingWhitespace ? <span aria-hidden="true">{trailingWhitespace}</span> : null}
      </Fragment>
    );
  };

  const renderPluginAwareMarkdown = (text: string, keyPrefix: string): ReactNode => {
    const tokenPattern = /@plugin:([a-z]+)(?=$|[\s.,!?;:)\]}])/g;
    const nodes: ReactNode[] = [];
    let cursor = 0;
    let match: RegExpExecArray | null;
    let pluginCount = 0;

    while ((match = tokenPattern.exec(text)) !== null) {
      const plugin = getPluginById(match[1] ?? "");
      if (!plugin) continue;
      if (match.index > cursor) {
        nodes.push(
          renderInlineMarkdownSegment(
            text.slice(cursor, match.index),
            `${keyPrefix}:text:${cursor}`,
          ),
        );
      }
      nodes.push(
        <PluginMentionChip
          key={`${keyPrefix}:plugin:${plugin.id}:${pluginCount}`}
          pluginId={plugin.id}
        />,
      );
      cursor = match.index + match[0].length;
      pluginCount += 1;
    }

    if (pluginCount === 0) {
      return (
        <ChatMarkdown
          text={text}
          cwd={props.markdownCwd}
          threadRef={ctx.threadRef ?? undefined}
          skills={props.skills}
          className="text-foreground"
          lineBreaks
        />
      );
    }
    if (cursor < text.length) {
      nodes.push(renderInlineMarkdownSegment(text.slice(cursor), `${keyPrefix}:text:${cursor}`));
    }
    return <div className="whitespace-pre-wrap wrap-break-word">{nodes}</div>;
  };

  const reviewCommentSegments = parseReviewCommentMessageSegments(props.text);
  if (reviewCommentSegments.some((segment) => segment.kind === "review-comment")) {
    return (
      <div className="space-y-3 text-sm leading-relaxed text-foreground">
        {reviewCommentSegments.map((segment) =>
          segment.kind === "text" ? (
            segment.text.trim().length > 0 ? (
              <div key={segment.id} className="wrap-break-word">
                <ChatMarkdown
                  text={segment.text.trim()}
                  cwd={props.markdownCwd}
                  threadRef={ctx.threadRef ?? undefined}
                  skills={props.skills}
                  className="text-foreground"
                  lineBreaks
                />
              </div>
            ) : null
          ) : (
            <UserMessageReviewCommentCard key={segment.comment.id} comment={segment.comment} />
          ),
        )}
      </div>
    );
  }

  if (props.terminalContexts.length > 0) {
    const hasEmbeddedInlineLabels = textContainsInlineTerminalContextLabels(
      props.text,
      props.terminalContexts,
    );
    const inlinePrefix = buildInlineTerminalContextText(props.terminalContexts);
    const inlineNodes: ReactNode[] = [];

    if (hasEmbeddedInlineLabels) {
      let cursor = 0;

      for (const context of props.terminalContexts) {
        const label = formatInlineTerminalContextLabel(context.header);
        const matchIndex = props.text.indexOf(label, cursor);
        if (matchIndex === -1) {
          inlineNodes.length = 0;
          break;
        }
        if (matchIndex > cursor) {
          inlineNodes.push(
            renderInlineMarkdownSegment(
              props.text.slice(cursor, matchIndex),
              `user-terminal-context-inline-before:${context.header}:${cursor}`,
            ),
          );
        }
        inlineNodes.push(
          <UserMessageTerminalContextInlineLabel
            key={`user-terminal-context-inline:${context.header}`}
            context={context}
          />,
        );
        cursor = matchIndex + label.length;
      }

      if (inlineNodes.length > 0) {
        if (cursor < props.text.length) {
          inlineNodes.push(
            renderInlineMarkdownSegment(
              props.text.slice(cursor),
              `user-message-terminal-context-inline-rest:${cursor}`,
            ),
          );
        }

        return (
          <div className="whitespace-pre-wrap wrap-break-word text-sm leading-relaxed text-foreground">
            {inlineNodes}
          </div>
        );
      }
    }

    for (const context of props.terminalContexts) {
      inlineNodes.push(
        <UserMessageTerminalContextInlineLabel
          key={`user-terminal-context-inline:${context.header}`}
          context={context}
        />,
      );
      inlineNodes.push(
        <span key={`user-terminal-context-inline-space:${context.header}`} aria-hidden="true">
          {" "}
        </span>,
      );
    }

    if (props.text.length > 0) {
      inlineNodes.push(renderPluginAwareMarkdown(props.text, "user-message-terminal-context"));
    } else if (inlinePrefix.length === 0) {
      return null;
    }

    return (
      <div className="whitespace-pre-wrap wrap-break-word text-sm leading-relaxed text-foreground">
        {inlineNodes}
      </div>
    );
  }

  if (props.text.length === 0) {
    return null;
  }

  return renderPluginAwareMarkdown(props.text, "user-message");
});

function UserMessageReviewCommentCard({ comment }: { comment: ReviewCommentContext }) {
  const ctx = use(TimelineRowCtx);
  const fenceLanguage = comment.fenceLanguage ?? "diff";
  const renderablePatch = getRenderablePatch(
    buildReviewCommentRenderablePatch(comment),
    `review-comment:${comment.id}`,
  );

  return (
    <div className="space-y-2 rounded-lg border border-border/70 bg-background/70 p-3">
      <div className="space-y-1">
        <div className="text-xs font-medium text-foreground">
          {formatWorkspaceRelativePath(comment.filePath, ctx.workspaceRoot)}
        </div>
        <div className="text-[11px] text-muted-foreground">
          {comment.sectionTitle} · {comment.rangeLabel}
        </div>
      </div>
      {comment.text.length > 0 && (
        <div className="whitespace-pre-wrap wrap-break-word text-sm">
          <SkillInlineText text={comment.text} skills={ctx.skills} />
        </div>
      )}
      {fenceLanguage !== "diff" && comment.diff.trim().length > 0 && (
        <ChatMarkdown
          text={formatReviewCommentFence(fenceLanguage, comment.diff)}
          cwd={ctx.markdownCwd}
          threadRef={ctx.threadRef ?? undefined}
          skills={ctx.skills}
          className="text-foreground"
        />
      )}
      {renderablePatch?.kind === "files" &&
        renderablePatch.files.map((fileDiff) => (
          <FileDiff
            key={resolveFileDiffPath(fileDiff)}
            fileDiff={fileDiff}
            options={{
              collapsed: false,
              diffStyle: "unified",
              theme: resolveDiffThemeName(ctx.resolvedTheme),
            }}
          />
        ))}
      {renderablePatch?.kind === "raw" && (
        <pre className="overflow-x-auto rounded-md bg-muted/40 p-2 text-xs">
          {renderablePatch.text}
        </pre>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Structural sharing — reuse old row references when data hasn't changed
// so LegendList (and React) can skip re-rendering unchanged items.
// ---------------------------------------------------------------------------

/** Returns a structurally-shared copy of `rows`: for each row whose content
 *  hasn't changed since last call, the previous object reference is reused. */
function useStableRows(rows: MessagesTimelineRow[]): MessagesTimelineRow[] {
  const prevState = useRef<StableMessagesTimelineRowsState>({
    byId: new Map<string, MessagesTimelineRow>(),
    result: [],
  });

  return useMemo(() => {
    const nextState = computeStableMessagesTimelineRows(rows, prevState.current);
    prevState.current = nextState;
    return nextState.result;
  }, [rows]);
}

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

function formatWorkingTimer(startIso: string, endIso: string): string | null {
  const startedAtMs = Date.parse(startIso);
  const endedAtMs = Date.parse(endIso);
  if (!Number.isFinite(startedAtMs) || !Number.isFinite(endedAtMs)) {
    return null;
  }

  const elapsedSeconds = Math.max(0, Math.floor((endedAtMs - startedAtMs) / 1000));
  if (elapsedSeconds < 60) {
    return `${elapsedSeconds}s`;
  }

  const hours = Math.floor(elapsedSeconds / 3600);
  const minutes = Math.floor((elapsedSeconds % 3600) / 60);
  const seconds = elapsedSeconds % 60;

  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }

  return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
}

function formatWorkingTimerNow(startIso: string): string {
  return formatWorkingTimer(startIso, new Date().toISOString()) ?? "0s";
}

type WorkEntryIconName =
  | "check"
  | "circle-alert"
  | "eye"
  | "file"
  | "file-pen-line"
  | "file-plus-2"
  | "folder"
  | "folder-git"
  | "folder-search"
  | "search"
  | "globe"
  | "git-pull-request"
  | "code-2"
  | "search-web"
  | "hammer"
  | "keyboard"
  | "list-checks"
  | "calendar-clock"
  | "message-circle"
  | "messages-square"
  | "mcp"
  | "plug-zap"
  | "unplug"
  | "send"
  | "paintbrush"
  | "pencil-ruler"
  | "rotate-ccw"
  | "mouse-pointer-click"
  | "pause-circle"
  | "play-circle"
  | "square-pen"
  | "terminal"
  | "trash-2"
  | "wrench"
  | "x"
  | "archive"
  | "bookmark"
  | "bookmark-plus"
  | "circle-dot"
  | "corner-down-right"
  | "plug"
  | "split"
  | ComputerUseIconName;

// Single stroke width for every tool-call icon on the 24 grid (thin monoline).
const TOOL_ICON_STROKE_WIDTH = 1.75;
const TOOL_ICON_PROPS = { strokeWidth: TOOL_ICON_STROKE_WIDTH, "aria-hidden": true } as const;

const COMPUTER_USE_ICON_COMPONENTS: Partial<
  Record<ComputerUseIconName, ComponentType<{ className?: string; "aria-hidden"?: boolean }>>
> = {
  "mouse-pointer-2": MousePointer2Icon,
  "mouse-pointer": MousePointerIcon,
  mouse: MouseIcon,
  menu: MenuIcon,
  move: MoveIcon,
  type: TypeIcon,
  command: CommandIcon,
  "text-cursor-input": TextCursorInputIcon,
  "arrow-down-up": ArrowDownUpIcon,
  "layout-grid": LayoutGridIcon,
  "panels-top-left": PanelsTopLeftIcon,
  "scan-eye": ScanEyeIcon,
  rocket: RocketIcon,
  power: PowerIcon,
  bug: BugIcon,
  "app-window": AppWindowIcon,
  monitor: MonitorIcon,
  crosshair: CrosshairIcon,
  "toggle-right": ToggleRightIcon,
  route: RouteIcon,
  palette: PaletteIcon,
  "shield-check": ShieldCheckIcon,
  activity: ActivityIcon,
  "sliders-horizontal": SlidersHorizontalIcon,
  settings: SettingsIcon,
  "list-tree": ListTreeIcon,
  "zoom-in": ZoomInIcon,
  video: VideoIcon,
  square: SquareIcon,
  radio: RadioIcon,
  history: HistoryIcon,
  download: DownloadIcon,
  "log-out": LogOutIcon,
  "refresh-cw": RefreshCwIcon,
};

function WorkEntryIconSvg({ name, className }: { name: WorkEntryIconName; className: string }) {
  const ComputerUseIcon = COMPUTER_USE_ICON_COMPONENTS[name as ComputerUseIconName];
  if (ComputerUseIcon) return <ComputerUseIcon className={className} {...TOOL_ICON_PROPS} />;
  switch (name) {
    case "circle-dot":
      return <CircleDotIcon className={className} {...TOOL_ICON_PROPS} />;
    case "check":
      return <CheckIcon className={className} {...TOOL_ICON_PROPS} />;
    case "circle-alert":
      return <CircleAlertIcon className={className} {...TOOL_ICON_PROPS} />;
    case "eye":
      return <EyeIcon className={className} {...TOOL_ICON_PROPS} />;
    case "file":
      return <FileIcon className={className} {...TOOL_ICON_PROPS} />;
    case "file-pen-line":
      return <FilePenLineIcon className={className} {...TOOL_ICON_PROPS} />;
    case "file-plus-2":
      return <FilePlus2Icon className={className} {...TOOL_ICON_PROPS} />;
    case "folder":
      return <FolderIcon className={className} {...TOOL_ICON_PROPS} />;
    case "folder-git":
      return <FolderGit2Icon className={className} {...TOOL_ICON_PROPS} />;
    case "folder-search":
      return <FolderSearchIcon className={className} {...TOOL_ICON_PROPS} />;
    case "search":
      return <SearchIcon className={className} {...TOOL_ICON_PROPS} />;
    case "globe":
      return <GlobeIcon className={className} {...TOOL_ICON_PROPS} />;
    case "git-pull-request":
      return <GitPullRequestIcon className={className} {...TOOL_ICON_PROPS} />;
    case "search-web":
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden>
          <path
            d="M4.75 9.75a5 5 0 1 0 10 0 5 5 0 0 0-10 0Z"
            stroke="currentColor"
            strokeWidth={TOOL_ICON_STROKE_WIDTH}
          />
          <path
            d="m13.4 13.4 5.85 5.85"
            stroke="currentColor"
            strokeWidth={TOOL_ICON_STROKE_WIDTH}
            strokeLinecap="round"
          />
          <path
            d="M9.75 6.9v5.7M6.9 9.75h5.7"
            stroke="currentColor"
            strokeWidth={TOOL_ICON_STROKE_WIDTH}
            strokeLinecap="round"
          />
        </svg>
      );
    case "code-2":
      return <Code2Icon className={className} {...TOOL_ICON_PROPS} />;
    case "hammer":
      return <HammerIcon className={className} {...TOOL_ICON_PROPS} />;
    case "keyboard":
      return <KeyboardIcon className={className} {...TOOL_ICON_PROPS} />;
    case "list-checks":
      return <ListChecksIcon className={className} {...TOOL_ICON_PROPS} />;
    case "archive":
      return <ArchiveIcon className={className} {...TOOL_ICON_PROPS} />;
    case "bookmark":
      return <BookmarkIcon className={className} {...TOOL_ICON_PROPS} />;
    case "bookmark-plus":
      return <BookmarkPlusIcon className={className} {...TOOL_ICON_PROPS} />;
    case "corner-down-right":
      return <CornerDownRightIcon className={className} {...TOOL_ICON_PROPS} />;
    case "plug":
      return <PlugIcon className={className} {...TOOL_ICON_PROPS} />;
    case "split":
      return <SplitIcon className={className} {...TOOL_ICON_PROPS} />;
    case "calendar-clock":
      return <CalendarClockIcon className={className} {...TOOL_ICON_PROPS} />;
    case "message-circle":
      return <MessageCircleIcon className={className} {...TOOL_ICON_PROPS} />;
    case "messages-square":
      return <MessagesSquareIcon className={className} {...TOOL_ICON_PROPS} />;
    case "mcp":
      return <PlugIcon className={className} {...TOOL_ICON_PROPS} />;
    case "plug-zap":
      return <PlugZapIcon className={className} {...TOOL_ICON_PROPS} />;
    case "unplug":
      return <UnplugIcon className={className} {...TOOL_ICON_PROPS} />;
    case "send":
      return <SendIcon className={className} {...TOOL_ICON_PROPS} />;
    case "paintbrush":
      return <PaintbrushIcon className={className} {...TOOL_ICON_PROPS} />;
    case "pencil-ruler":
      return <PencilRulerIcon className={className} {...TOOL_ICON_PROPS} />;
    case "rotate-ccw":
      return <RotateCcwIcon className={className} {...TOOL_ICON_PROPS} />;
    case "mouse-pointer-click":
      return <MousePointerClickIcon className={className} {...TOOL_ICON_PROPS} />;
    case "pause-circle":
      return <PauseCircleIcon className={className} {...TOOL_ICON_PROPS} />;
    case "play-circle":
      return <PlayCircleIcon className={className} {...TOOL_ICON_PROPS} />;
    case "square-pen":
      return <SquarePenIcon className={className} {...TOOL_ICON_PROPS} />;
    case "terminal":
      return <TerminalIcon className={className} {...TOOL_ICON_PROPS} />;
    case "trash-2":
      return <Trash2Icon className={className} {...TOOL_ICON_PROPS} />;
    case "wrench":
      return <WrenchIcon className={className} {...TOOL_ICON_PROPS} />;
    case "x":
      return <XIcon className={className} {...TOOL_ICON_PROPS} />;
    default:
      return null;
  }
}

function workToneIcon(tone: TimelineWorkEntry["tone"]): {
  iconName: WorkEntryIconName;
  className: string;
} {
  if (tone === "error") {
    return {
      iconName: "circle-alert",
      className: "text-foreground/92",
    };
  }
  if (tone === "thinking") {
    return {
      iconName: "circle-dot",
      className: "text-foreground/92",
    };
  }
  if (tone === "info") {
    return {
      iconName: "check",
      className: "text-muted-foreground",
    };
  }
  return {
    iconName: "wrench",
    className: "text-foreground/92",
  };
}

function workEntryPreview(
  workEntry: Pick<TimelineWorkEntry, "detail" | "command" | "changedFiles">,
  workspaceRoot: string | undefined,
) {
  if (workEntry.command) return workEntry.command;
  if (workEntry.detail) return workEntry.detail;
  if ((workEntry.changedFiles?.length ?? 0) === 0) return null;
  const [firstPath] = workEntry.changedFiles ?? [];
  if (!firstPath) return null;
  const displayPath = formatWorkspaceRelativePath(firstPath, workspaceRoot);
  return workEntry.changedFiles!.length === 1
    ? displayPath
    : `${displayPath} +${workEntry.changedFiles!.length - 1} more`;
}

function workEntryRawCommand(
  workEntry: Pick<TimelineWorkEntry, "command" | "rawCommand">,
): string | null {
  const rawCommand = workEntry.rawCommand?.trim();
  if (!rawCommand || !workEntry.command) {
    return null;
  }
  return rawCommand === workEntry.command.trim() ? null : rawCommand;
}

function dynamicToolCallExpandedBody(data: unknown): string | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return null;
  }

  const record = data as Record<string, unknown>;
  const metadata: string[] = [];
  if (typeof record.provider === "string" && record.provider.trim()) {
    metadata.push(`Provider: ${record.provider.trim()}`);
  }
  if (typeof record.errorTag === "string" && record.errorTag.trim()) {
    metadata.push(`Error type: ${record.errorTag.trim()}`);
  }
  if (typeof record.retryCount === "number" && typeof record.maxRetries === "number") {
    metadata.push(`Retry: ${record.retryCount}/${record.maxRetries}`);
  }

  const reason = typeof record.reason === "string" ? record.reason.trim() : "";
  if (reason) {
    return [metadata.join("\n"), `Error\n${reason}`].filter(Boolean).join("\n\n");
  }
  return metadata.length > 0 ? metadata.join("\n") : null;
}

type WebSearchResultPreview = {
  readonly title: string;
  readonly snippet: string;
  readonly url: string;
  readonly faviconUrl: string | null;
  readonly domain: string;
};

function webSearchResultPreviews(data: unknown): WebSearchResultPreview[] {
  if (!data || typeof data !== "object" || Array.isArray(data)) return [];
  const record = data as Record<string, unknown>;
  const result =
    record.result && typeof record.result === "object" && !Array.isArray(record.result)
      ? (record.result as Record<string, unknown>)
      : null;
  const output =
    typeof result?.output === "string"
      ? result.output
      : typeof record.output === "string"
        ? record.output
        : "";
  const directResults = Array.isArray(record.results)
    ? record.results
    : result && Array.isArray(result.results)
      ? result.results
      : null;

  let parsed: unknown;
  try {
    parsed = output ? JSON.parse(output) : null;
  } catch {
    parsed = null;
  }
  const parsedResults =
    parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>).results
      : null;
  const candidates = Array.isArray(directResults)
    ? directResults
    : Array.isArray(parsedResults)
      ? parsedResults
      : [...output.matchAll(/https?:\/\/[^\s)]+/gu)].map(([url]) => ({ url }));
  const previews: WebSearchResultPreview[] = [];
  const seenDomains = new Set<string>();
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) continue;
    const value = candidate as Record<string, unknown>;
    const url = typeof value.url === "string" ? value.url.trim() : "";
    if (!url) continue;
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      continue;
    }
    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") continue;
    const domain = parsedUrl.hostname.replace(/^www\./iu, "");
    if (!domain || seenDomains.has(domain)) continue;
    seenDomains.add(domain);
    const faviconUrl =
      typeof value.favicon_url === "string" && value.favicon_url.trim()
        ? value.favicon_url.trim()
        : null;
    previews.push({
      title: typeof value.title === "string" ? value.title.trim() : domain,
      snippet: typeof value.snippet === "string" ? value.snippet.trim() : "",
      url,
      faviconUrl,
      domain,
    });
  }
  return previews.slice(0, 6);
}

function WebSearchSourceFavicon({
  source,
  index,
}: {
  readonly source: WebSearchResultPreview;
  readonly index: number;
}) {
  const [loaded, setLoaded] = useState(false);
  const [faviconIndex, setFaviconIndex] = useState(0);
  const faviconUrls = [
    ...(source.faviconUrl ? [source.faviconUrl] : []),
    ...faviconUrlsForOrigin(source.url, 32),
  ].filter((url, index, urls) => urls.indexOf(url) === index);
  const faviconUrl = faviconUrls[faviconIndex];
  const failed = faviconUrl === undefined;
  const className = cn(
    "relative flex size-4 shrink-0 items-center justify-center overflow-hidden rounded-full border border-background bg-muted/45",
    index > 0 && "-ml-1.5",
  );
  if (failed) {
    return (
      <span
        aria-hidden="true"
        className={cn(className, "p-0 text-[8px] font-semibold text-muted-foreground")}
        title={source.domain}
      >
        {source.domain.charAt(0).toUpperCase()}
      </span>
    );
  }
  return (
    <span className={className} title={source.domain}>
      <img
        alt=""
        aria-hidden="true"
        className={cn(
          "relative size-full object-contain p-px transition-opacity duration-150",
          !loaded && "opacity-0",
        )}
        src={faviconUrl}
        onLoad={() => setLoaded(true)}
        onError={() => {
          setLoaded(false);
          setFaviconIndex((current) => current + 1);
        }}
      />
    </span>
  );
}

function WebSearchSourcePlaceholder({ className }: { readonly className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("size-4 shrink-0 rounded-full border border-background bg-muted/45", className)}
    />
  );
}

function WebSearchSourceLogos({
  sources,
  loading,
}: {
  readonly sources: ReadonlyArray<WebSearchResultPreview>;
  readonly loading: boolean;
}) {
  if (sources.length === 0) {
    if (!loading) return null;
    return (
      <span className="flex shrink-0 items-center pl-0.5" aria-label="Finding relevant sources">
        <WebSearchSourcePlaceholder />
      </span>
    );
  }
  return (
    <span
      className="flex shrink-0 items-center pl-0.5"
      aria-label={`Sites searched: ${sources.map((source) => source.domain).join(", ")}`}
    >
      {sources.map((source, index) => (
        <WebSearchSourceFavicon key={source.url} source={source} index={index} />
      ))}
    </span>
  );
}

function buildToolCallExpandedBody(
  workEntry: TimelineWorkEntry,
  workspaceRoot: string | undefined,
): string | null {
  const blocks: string[] = [];
  if (workEntry.itemType === "web_search" && workEntry.toolData !== undefined) {
    const results = webSearchResultPreviews(workEntry.toolData);
    if (results.length > 0) {
      blocks.push(
        results
          .map((result, index) =>
            [`${index + 1}. ${result.title}`, result.domain, result.snippet, result.url]
              .filter(Boolean)
              .join("\n"),
          )
          .join("\n\n"),
      );
    }
  }
  if (workEntry.itemType === "mcp_tool_call" && workEntry.toolData !== undefined) {
    blocks.push(`MCP call\n${JSON.stringify(workEntry.toolData, null, 2)}`);
  }
  if (workEntry.itemType === "dynamic_tool_call" && workEntry.toolData !== undefined) {
    const dynamicDetails = dynamicToolCallExpandedBody(workEntry.toolData);
    if (dynamicDetails) {
      blocks.push(dynamicDetails);
    }
  }
  const raw = workEntryRawCommand(workEntry);
  if (raw?.trim()) {
    blocks.push(raw.trim());
  } else if (workEntry.command?.trim()) {
    blocks.push(workEntry.command.trim());
  }
  if (workEntry.detail?.trim()) {
    blocks.push(workEntry.detail.trim());
  }
  const changedFiles = workEntry.changedFiles ?? [];
  if (changedFiles.length > 0) {
    blocks.push(
      changedFiles
        .map((filePath) => formatWorkspaceRelativePath(filePath, workspaceRoot))
        .join("\n"),
    );
  }
  return blocks.length > 0 ? blocks.join("\n\n") : null;
}

function resolvePluginToolId(toolName: string | undefined): PluginId | undefined {
  const normalizedName = toolName?.trim().toLowerCase() ?? "";
  return PLUGINS.find((plugin) => normalizedName.startsWith(`${plugin.id}_`))?.id;
}

function pluginToolPresentationTitle(
  workEntry: Pick<TimelineWorkEntry, "toolName" | "toolData">,
): string | undefined {
  const pluginId = resolveWorkEntryPluginId(workEntry);
  if (pluginId === undefined) return undefined;
  const pluginName = getPluginById(pluginId)?.name;
  if (pluginName === undefined) return undefined;
  return `Use ${pluginName} integration`;
}

function resolveWorkEntryPluginId(
  workEntry: Pick<TimelineWorkEntry, "toolName" | "toolData">,
): PluginId | undefined {
  if (
    workEntry.toolData !== undefined &&
    workEntry.toolData !== null &&
    typeof workEntry.toolData === "object"
  ) {
    const toolData = workEntry.toolData as Record<string, unknown>;
    const pluginIdCandidates = [
      toolData.pluginId,
      (toolData.rawInput as Record<string, unknown> | undefined)?.pluginId,
      (toolData.arguments as Record<string, unknown> | undefined)?.pluginId,
      (toolData.input as Record<string, unknown> | undefined)?.pluginId,
    ];
    for (const pluginId of pluginIdCandidates) {
      if (typeof pluginId === "string" && getPluginById(pluginId)?.id) {
        return getPluginById(pluginId)?.id ?? undefined;
      }
    }
  }
  return resolvePluginToolId(workEntry.toolName);
}

export function resolveWorkEntryToolIconName(
  toolName: string | undefined,
): WorkEntryIconName | undefined {
  const normalizedName = toolName?.trim().toLowerCase() ?? "";
  switch (normalizedName) {
    case "sparky_threads_list":
      return "messages-square";
    case "sparky_project_branches":
      return "folder-git";
    case "sparky_thread_models":
      return "sliders-horizontal";
    case "sparky_thread_read":
      return "eye";
    case "sparky_thread_create":
      return "file-plus-2";
    case "sparky_thread_message":
      return "message-circle";
    case "sparky_thread_steer":
      return "corner-down-right";
    case "sparky_thread_archive":
    case "sparky_thread_unarchive":
      return "archive";
    case "memory_add":
      return "bookmark-plus";
    case "memory_update":
      return "bookmark";
    case "memory_search":
      return "search";
    case "memory_delete":
      return "trash-2";
    case "sparky_mcp_list_tools":
      return "list-checks";
    case "sparky_mcp_setup_server":
      return "plug-zap";
    case "sparky_mcp_remove_server":
      return "unplug";
    case "sparky_mcp_call_tool":
      return "send";
    case "sparky_ui_get":
      return "paintbrush";
    case "sparky_ui_update":
      return "pencil-ruler";
    case "sparky_ui_restore":
      return "rotate-ccw";
    case "ls":
    case "list_files":
      return "folder";
    case "read":
      return "file";
    case "grep":
      return "search";
    case "find":
      return "folder-search";
    case "create_worktree":
      return "folder-git";
    case "getpullrequestcomments":
      return "messages-square";
    case "html_render":
      return "eye";
    case "write":
      return "file-plus-2";
    case "edit":
    case "multiedit":
    case "notebookedit":
      return "file-pen-line";
    // Claude Code tools (names not already mapped above).
    case "bash":
    case "bashoutput":
      return "terminal";
    case "killshell":
      return "square";
    case "askuserquestion":
      return "message-circle";
    case "exitplanmode":
      return "list-checks";
    case "glob":
      return "folder-search";
    case "task":
    case "agent":
      return "split";
    case "todowrite":
      return "list-checks";
    case "webfetch":
      return "globe";
    case "websearch":
      return "search-web";
    case "image_view":
    case "t3-code_image_view":
      return "eye";
    case "automation_list":
      return "calendar-clock";
    case "automation_create":
      return "calendar-clock";
    case "automation_run_now":
      return "play-circle";
    case "automation_toggle":
      return "pause-circle";
    case "automation_delete":
      return "trash-2";
    default:
      return normalizedName.includes("archive") ? "archive" : undefined;
  }
}

function workEntryIconName(workEntry: TimelineWorkEntry): WorkEntryIconName {
  if (
    workEntry.sourceActivityKind === "user-input.requested" ||
    workEntry.sourceActivityKind === "user-input.resolved"
  ) {
    return "message-circle";
  }
  const computerUseAction = resolveComputerUseAction(workEntry.toolName, workEntry.toolData);
  if (computerUseAction) return computerUseAction.icon;
  const toolIconName = resolveWorkEntryToolIconName(resolveWorkEntryToolKey(workEntry));
  if (toolIconName) return toolIconName;
  if (workEntry.requestKind === "command") return "terminal";
  if (workEntry.requestKind === "file-read") return "eye";
  if (workEntry.requestKind === "file-change") return "square-pen";

  if (workEntry.itemType === "command_execution" || workEntry.command) {
    return "terminal";
  }
  if (workEntry.itemType === "file_change" || (workEntry.changedFiles?.length ?? 0) > 0) {
    return "square-pen";
  }
  if (workEntry.itemType === "web_search") return "search-web";
  if (workEntry.itemType === "image_view") return "eye";

  const toolName = workEntry.toolName?.trim().toLowerCase();
  if (toolName === "update_plan") return "list-checks";
  if (toolName?.startsWith("preview_")) {
    if (toolName === "preview_click") return "mouse-pointer-click";
    if (toolName === "preview_type" || toolName === "preview_press") return "keyboard";
    if (toolName === "preview_evaluate") return "code-2";
    if (toolName === "preview_snapshot") return "eye";
    return "globe";
  }

  switch (workEntry.itemType) {
    case "mcp_tool_call":
      return "mcp";
    case "dynamic_tool_call":
    case "collab_agent_tool_call":
      return "hammer";
  }

  return workToneIcon(workEntry.tone).iconName;
}

function capitalizePhrase(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return value;
  }
  return `${trimmed.charAt(0).toUpperCase()}${trimmed.slice(1)}`;
}

function toolWorkEntryHeading(workEntry: TimelineWorkEntry): string {
  const computerUseAction = resolveComputerUseAction(workEntry.toolName, workEntry.toolData);
  if (computerUseAction) return computerUseAction.label;
  switch (workEntry.toolName?.trim().toLowerCase()) {
    case "sparky_threads_list":
      return "List threads";
    case "sparky_project_branches":
      return "List project branches";
    case "sparky_thread_models":
      return "List thread models";
    case "sparky_thread_read":
      return "Read thread";
    case "sparky_thread_create":
      return "Create thread";
    case "sparky_thread_message":
      return "Message thread";
    case "sparky_thread_steer":
      return "Steer thread";
  }
  if (workEntry.toolName === "sparky_mcp_setup_server") return "Set up MCP server";
  if (workEntry.toolName === "sparky_mcp_list_tools") return "Discover MCP tools";
  if (workEntry.toolName === "sparky_mcp_call_tool") return "Run MCP tool";
  if (workEntry.toolName === "sparky_mcp_remove_server") return "Remove MCP server";
  if (workEntry.toolName === "sparky_ui_get") return "Read Sparky UI";
  if (workEntry.toolName === "sparky_ui_update") return "Update Sparky UI";
  if (workEntry.toolName === "sparky_ui_restore") return "Restore Sparky UI";
  const claudeHeading = claudeCodeToolHeading(resolveWorkEntryToolKey(workEntry));
  if (claudeHeading) return claudeHeading;
  const pluginTitle = pluginToolPresentationTitle(workEntry);
  if (pluginTitle) return pluginTitle;
  if (workEntry.itemType === "web_search") {
    return workEntry.toolLifecycleStatus === "inProgress"
      ? "Finding relevant sources"
      : "Found relevant sources";
  }
  if (!workEntry.toolTitle) {
    return capitalizePhrase(normalizeCompactToolLabel(workEntry.label));
  }
  return capitalizePhrase(normalizeCompactToolLabel(workEntry.toolTitle));
}

const ACTIVITY_PROGRESSIVE_VERBS: Readonly<Record<string, string>> = {
  call: "Calling",
  check: "Checking",
  create: "Creating",
  delete: "Deleting",
  discover: "Discovering",
  edit: "Editing",
  fetch: "Fetching",
  find: "Finding",
  list: "Listing",
  message: "Messaging",
  open: "Opening",
  read: "Reading",
  run: "Running",
  search: "Searching",
  set: "Setting",
  steer: "Steering",
  update: "Updating",
  use: "Using",
  view: "Viewing",
  write: "Writing",
};

/** Short status the agent attached to its current tool call, when it sent one. */
function agentProvidedStatusText(toolData: unknown): string | null {
  if (!toolData || typeof toolData !== "object" || Array.isArray(toolData)) return null;
  const record = toolData as Record<string, unknown>;
  const input =
    record.input && typeof record.input === "object" && !Array.isArray(record.input)
      ? (record.input as Record<string, unknown>)
      : record;
  if (Array.isArray(input.todos)) {
    for (const todo of input.todos) {
      if (!todo || typeof todo !== "object") continue;
      const item = todo as Record<string, unknown>;
      if (item.status === "in_progress" && typeof item.activeForm === "string") {
        const activeForm = item.activeForm.trim();
        if (activeForm) return activeForm;
      }
    }
  }
  for (const source of [record, input]) {
    for (const key of ["status", "activeForm", "description"]) {
      const value = source[key];
      if (typeof value === "string" && value.trim() && value.trim().length <= 120) {
        return value.trim();
      }
    }
  }
  return null;
}

/** One-line description of what the agent is doing in its current tool call. */
function workActivityStatusText(
  workEntry: TimelineWorkEntry,
  workspaceRoot: string | undefined,
): string {
  const agentStatus = agentProvidedStatusText(workEntry.toolData);
  if (agentStatus) return capitalizePhrase(agentStatus);
  const heading = toolWorkEntryHeading(workEntry);
  const [firstWord = "", ...rest] = heading.split(" ");
  const progressiveVerb = ACTIVITY_PROGRESSIVE_VERBS[firstWord.toLowerCase()];
  const action = progressiveVerb ? [progressiveVerb, ...rest].join(" ") : heading;
  const [firstPath] = workEntry.changedFiles ?? [];
  if (firstPath) {
    const displayPath = formatWorkspaceRelativePath(firstPath, workspaceRoot);
    return `${action} ${displayPath.split("/").at(-1) ?? displayPath}`;
  }
  return action;
}

const stopRowToggle = (e: { stopPropagation: () => void }) => e.stopPropagation();

const SimpleWorkEntryRow = memo(function SimpleWorkEntryRow(props: {
  workEntry: TimelineWorkEntry;
  workspaceRoot: string | undefined;
}) {
  const { workEntry, workspaceRoot } = props;
  const activity = use(TimelineRowActivityCtx);
  const [expanded, setExpanded] = useState(false);
  const iconConfig = workToneIcon(workEntry.tone);
  const showWarningIndicator = workEntry.sourceActivityKind === "runtime.warning";
  const pluginId = resolveWorkEntryPluginId(workEntry);
  const isWebSearch = workEntry.itemType === "web_search";
  const webSearchSources = isWebSearch ? webSearchResultPreviews(workEntry.toolData) : [];
  const webSearchIsLoading =
    isWebSearch &&
    (workEntry.toolLifecycleStatus === "inProgress" ||
      (!workEntry.toolLifecycleStatus && activity.activeTurnInProgress));
  const entryIconName = showWarningIndicator ? "x" : workEntryIconName(workEntry);
  const heading = toolWorkEntryHeading(workEntry);
  const rawPreview = isWebSearch ? null : workEntryPreview(workEntry, workspaceRoot);
  const preview =
    rawPreview &&
    normalizeCompactToolLabel(rawPreview).toLowerCase() ===
      normalizeCompactToolLabel(heading).toLowerCase()
      ? null
      : rawPreview;
  const displayText = preview ? `${heading} - ${preview}` : heading;
  const showDiffStats =
    workEntry.diffStats !== undefined &&
    (workEntry.diffStats.additions > 0 || workEntry.diffStats.deletions > 0);
  const expandedBody = buildToolCallExpandedBody(workEntry, workspaceRoot);
  const canExpand = expandedBody !== null;
  const showRetry =
    workEntry.tone === "error" &&
    activity.retryableTurnId !== null &&
    workEntry.turnId === activity.retryableTurnId &&
    activity.onRetryLastTurn !== undefined;
  const iconWrapperClass = cn(
    "flex size-6 shrink-0 items-center justify-center",
    showWarningIndicator
      ? "text-destructive"
      : workEntry.tone === "tool"
        ? "text-muted-foreground/65"
        : iconConfig.className,
  );
  const headingClass = showWarningIndicator
    ? "font-medium text-warning"
    : "font-medium text-foreground/82";
  const rowToggleProps = canExpand
    ? {
        role: "button" as const,
        tabIndex: 0 as const,
        "aria-label": displayText,
        "aria-expanded": expanded,
        onClick: () => setExpanded((v) => !v),
        onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setExpanded((v) => !v);
          }
        },
      }
    : {};

  return (
    <div
      className={cn(
        "flex flex-col rounded-md px-0.5 py-0.5 transition-colors",
        canExpand &&
          "cursor-pointer hover:bg-accent/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70",
      )}
      {...rowToggleProps}
    >
      <div className="flex select-none items-center gap-1.5 transition-[opacity,translate] duration-200">
        <span className={iconWrapperClass}>
          {webSearchSources.length > 0 || webSearchIsLoading ? (
            <WebSearchSourceLogos sources={webSearchSources} loading={webSearchIsLoading} />
          ) : pluginId ? (
            <PluginLogo pluginId={pluginId} className="size-4 opacity-80" />
          ) : (
            <WorkEntryIconSvg
              name={entryIconName}
              className="block size-4 shrink-0 stroke-[1.8] opacity-80"
            />
          )}
        </span>
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <div className="min-w-0 flex-1 overflow-hidden">
            <p className="flex min-w-0 w-full items-baseline gap-1.5 text-sm leading-5">
              <span
                className={cn(
                  "min-w-0 shrink truncate",
                  headingClass,
                  workEntry.toolLifecycleStatus === "inProgress" && "tool-activity-live",
                )}
              >
                {heading}
              </span>
              {preview && (
                <span className="min-w-0 flex-1 truncate text-muted-foreground/55">{preview}</span>
              )}
              {showDiffStats ? (
                <DiffStatLabel
                  additions={workEntry.diffStats?.additions ?? 0}
                  deletions={workEntry.diffStats?.deletions ?? 0}
                  layout="inline"
                  className="shrink-0 text-[10px] leading-4"
                />
              ) : null}
            </p>
          </div>
          {showRetry ? (
            <Button
              variant="ghost"
              size="xs"
              aria-label="Retry last turn"
              disabled={activity.isRetryingTurn}
              onClick={(event) => {
                event.stopPropagation();
                activity.onRetryLastTurn?.();
              }}
              onPointerDown={stopRowToggle}
              onKeyDown={stopRowToggle}
            >
              {activity.isRetryingTurn ? (
                <LoaderIcon className="animate-spin" aria-hidden />
              ) : (
                <RefreshCwIcon aria-hidden />
              )}
              Retry
            </Button>
          ) : null}
          <div className="flex shrink-0 items-center gap-px text-muted-foreground/55">
            <span
              className="flex size-4 shrink-0 items-center justify-center"
              aria-hidden={!canExpand}
            >
              {canExpand ? (
                <ChevronDownIcon
                  className={cn(
                    "size-3 shrink-0 opacity-70 transition-transform duration-200",
                    expanded && "rotate-180",
                  )}
                  aria-hidden
                />
              ) : null}
            </span>
          </div>
        </div>
      </div>
      {expanded && canExpand && expandedBody ? (
        <div
          className="mt-1 ms-7 cursor-default border-s border-border/45 ps-3 pt-0.5"
          onClick={stopRowToggle}
          onPointerDown={stopRowToggle}
        >
          <pre className="max-h-64 cursor-text overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-muted-foreground select-text">
            {expandedBody}
          </pre>
        </div>
      ) : null}
    </div>
  );
});
