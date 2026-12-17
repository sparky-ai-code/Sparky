import * as Equal from "effect/Equal";
import {
  formatDuration,
  workEntryIndicatesToolNeutralStatus,
  type TimelineEntry,
  type WorkLogEntry,
} from "../../session-logic";
import { type ChatMessage, type ProposedPlan, type TurnDiffSummary } from "../../types";
import { type MessageId, type OrchestrationLatestTurn, type TurnId } from "@sparky/contracts";

export const TIMELINE_MINIMAP_ITEM_SPACING = 8;
export const TIMELINE_MINIMAP_MIN_ITEMS = 2;
export const TIMELINE_MINIMAP_MAX_HEIGHT_CSS = "calc(100vh - 18rem)";
export const TIMELINE_CONTENT_MAX_WIDTH = 768;
export const TIMELINE_MINIMAP_PERSISTENT_GUTTER = 48;
export const STREAMING_MARKDOWN_FRAME_MS = 48;

export interface AgentThreadAttribution {
  readonly threadId: string;
  readonly environmentId: string;
  readonly message: string;
}

export function parseAgentThreadAttribution(text: string): AgentThreadAttribution | null {
  const match =
    /^\[Message from Sparky agent in thread (.+?) \(environment (.+?)\)\]\nReply to this agent with sparky_thread_message\(threadId=("(?:[^"\\]|\\.)*"), environmentId=("(?:[^"\\]|\\.)*")\)\. A reply in this conversation alone is not delivered to the sender\.\n\n([\s\S]*)$/.exec(
      text,
    );
  if (!match) return null;
  const [, , , threadLiteral, environmentLiteral, message] = match;
  if (threadLiteral === undefined || environmentLiteral === undefined || message === undefined) {
    return null;
  }
  try {
    const threadId = JSON.parse(threadLiteral) as unknown;
    const environmentId = JSON.parse(environmentLiteral) as unknown;
    if (typeof threadId !== "string" || typeof environmentId !== "string") return null;
    return { threadId, environmentId, message };
  } catch {
    return null;
  }
}

export function resolveStreamingMarkdownFlushDelay(lastFlushAt: number, now: number): number {
  if (!Number.isFinite(lastFlushAt) || !Number.isFinite(now)) {
    return STREAMING_MARKDOWN_FRAME_MS;
  }
  return Math.max(0, STREAMING_MARKDOWN_FRAME_MS - Math.max(0, now - lastFlushAt));
}

export interface TimelineEndState {
  readonly isAtEnd?: boolean;
  readonly isNearEnd?: boolean;
}

export function resolveTimelineIsAtEnd(state: TimelineEndState | undefined): boolean | undefined {
  return state?.isNearEnd ?? state?.isAtEnd;
}

/**
 * The rail's track always keeps a fixed spacing per tick, so long threads grow
 * the track instead of squashing the ticks together. The visible rail is capped
 * at TIMELINE_MINIMAP_MAX_HEIGHT_CSS and scrolls the track inside it.
 */
export function resolveTimelineMinimapTrackHeightPx(itemCount: number): number {
  return Math.max(1, (itemCount - 1) * TIMELINE_MINIMAP_ITEM_SPACING);
}

export function resolveTimelineMinimapTickOffsetPx(index: number): number {
  return Math.max(0, index) * TIMELINE_MINIMAP_ITEM_SPACING;
}

export function resolveTimelineMinimapHeightStyle(itemCount: number): string {
  const naturalHeight = resolveTimelineMinimapTrackHeightPx(itemCount);
  return `min(${naturalHeight}px, ${TIMELINE_MINIMAP_MAX_HEIGHT_CSS})`;
}

export function resolveTimelineMinimapTopPercent(index: number, itemCount: number): number {
  if (itemCount <= 1) {
    return 0;
  }
  return (Math.max(0, Math.min(index, itemCount - 1)) / (itemCount - 1)) * 100;
}

export function resolveTimelineMinimapIndexFromPointer(input: {
  readonly itemCount: number;
  readonly railTop: number;
  readonly railHeight: number;
  readonly pointerY: number;
}): number | null {
  if (input.itemCount <= 0 || input.railHeight <= 0) {
    return null;
  }
  if (input.itemCount === 1) {
    return 0;
  }

  const progress = Math.max(0, Math.min(1, (input.pointerY - input.railTop) / input.railHeight));
  return Math.max(0, Math.min(input.itemCount - 1, Math.round(progress * (input.itemCount - 1))));
}

export function resolveTimelineMinimapHasPersistentGutter(viewportWidth: number): boolean {
  if (!Number.isFinite(viewportWidth) || viewportWidth <= 0) {
    return false;
  }

  const contentWidth = Math.min(viewportWidth, TIMELINE_CONTENT_MAX_WIDTH);
  const sideGutter = Math.max(0, (viewportWidth - contentWidth) / 2);
  return sideGutter >= TIMELINE_MINIMAP_PERSISTENT_GUTTER;
}

export const TIMELINE_MINIMAP_HIT_STRIP_LEFT = 12;
export const TIMELINE_MINIMAP_HIT_STRIP_MAX_WIDTH = 40;
export const TIMELINE_MINIMAP_EXPANDED_HIT_STRIP_WIDTH = "22rem";

/**
 * The minimap overlays the viewport's left edge while the content column is
 * centered, so the side gutter between them shrinks under browser zoom or a
 * narrow pane. A fixed-width hover strip would then sit on top of the message
 * text and swallow its pointer events. Cap the strip's width so it never
 * extends past the gutter into the content column; 0 disables the strip.
 */
export function resolveTimelineMinimapHitStripWidth(viewportWidth: number): number {
  if (!Number.isFinite(viewportWidth) || viewportWidth <= 0) {
    return 0;
  }

  const contentWidth = Math.min(viewportWidth, TIMELINE_CONTENT_MAX_WIDTH);
  const sideGutter = Math.max(0, (viewportWidth - contentWidth) / 2);
  return Math.max(
    0,
    Math.min(
      TIMELINE_MINIMAP_HIT_STRIP_MAX_WIDTH,
      Math.floor(sideGutter) - TIMELINE_MINIMAP_HIT_STRIP_LEFT,
    ),
  );
}

/**
 * Once the preview is open, keep the full preview and the space leading to it
 * interactive. The collapsed strip remains gutter-capped so it cannot block
 * selecting message text.
 */
export function resolveTimelineMinimapInteractiveWidth(
  collapsedWidth: number,
  expanded: boolean,
): number | string {
  return expanded ? TIMELINE_MINIMAP_EXPANDED_HIT_STRIP_WIDTH : collapsedWidth;
}

function computeElapsedMs(startIso: string, endIso: string): number | null {
  const start = Date.parse(startIso);
  const end = Date.parse(endIso);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return Math.max(0, end - start);
}

function maxIsoTimestamp(a: string | null, b: string | null): string | null {
  if (a === null) return b;
  if (b === null) return a;
  const aMs = Date.parse(a);
  const bMs = Date.parse(b);
  if (!Number.isFinite(aMs)) return b;
  if (!Number.isFinite(bMs)) return a;
  return bMs > aMs ? b : a;
}

export interface TimelineDurationMessage {
  id: string;
  role: "user" | "assistant" | "system";
  createdAt: string;
  updatedAt: string;
  streaming: boolean;
}

export type TimelineLatestTurn = Pick<
  OrchestrationLatestTurn,
  "turnId" | "state" | "startedAt" | "completedAt"
>;

export type MessagesTimelineRow =
  | {
      kind: "work-activity";
      id: string;
      createdAt: string;
      groupId: string;
      /** Every visible tool call in this run of work, oldest first. */
      groupedEntries: WorkLogEntry[];
      /** The tool call the agent is running right now, or null once the group settles. */
      activeEntry: WorkLogEntry | null;
      /** Plain summary shown once the group has settled. */
      summary: string | null;
      expanded: boolean;
    }
  | {
      kind: "turn-fold";
      id: string;
      createdAt: string;
      turnId: TurnId;
      label: string;
      expanded: boolean;
    }
  | {
      kind: "message";
      id: string;
      createdAt: string;
      message: ChatMessage;
      durationStart: string;
      showAssistantMeta: boolean;
      showAssistantCopyButton: boolean;
      assistantCopyStreaming: boolean;
      assistantTurnDiffSummary?: TurnDiffSummary | undefined;
      visualReplyEntries?: WorkLogEntry[] | undefined;
      revertTurnCount?: number | undefined;
    }
  | {
      kind: "proposed-plan";
      id: string;
      createdAt: string;
      proposedPlan: ProposedPlan;
    }
  | {
      /** A background agent's status (finished, blocked or failed), shown on its own row so it is never hidden in a tool group. */
      kind: "agent-status";
      id: string;
      createdAt: string;
      label: string;
      detail: string | null;
      tone: WorkLogEntry["tone"];
    }
  | {
      /** Divider for a Commander that keeps working after an agent notification, between turns. */
      kind: "continued-working";
      id: string;
      createdAt: string;
      commanderName: string;
    }
  | { kind: "working"; id: string; createdAt: string | null };

/**
 * Colour for the divider's line and label. Light mode uses pure black. Dark mode
 * uses the theme's strongest text token, because black would vanish on the dark background.
 */
export const CONTINUED_WORKING_DIVIDER_TONE_CLASS = "text-black dark:text-foreground";

export interface StableMessagesTimelineRowsState {
  byId: Map<string, MessagesTimelineRow>;
  result: MessagesTimelineRow[];
}

export function computeMessageDurationStart(
  messages: ReadonlyArray<TimelineDurationMessage>,
): Map<string, string> {
  const result = new Map<string, string>();
  let lastBoundary: string | null = null;

  for (const message of messages) {
    if (message.role === "user") {
      lastBoundary = message.createdAt;
    }
    result.set(message.id, lastBoundary ?? message.createdAt);
    if (message.role === "assistant" && !message.streaming) {
      lastBoundary = message.updatedAt;
    }
  }

  return result;
}

export function normalizeCompactToolLabel(value: string): string {
  return value
    .replace(/_/g, " ")
    .replace(/\s+(?:complete|completed)\s*$/i, "")
    .trim();
}

export function resolveAssistantMessageCopyState({
  text,
  showCopyButton,
  streaming,
}: {
  text: string | null;
  showCopyButton: boolean;
  streaming: boolean;
}) {
  const hasText = text !== null && text.trim().length > 0;
  return {
    text: hasText ? text : null,
    visible: showCopyButton && hasText && !streaming,
  };
}

function deriveTerminalAssistantMessageIds(timelineEntries: ReadonlyArray<TimelineEntry>) {
  const lastAssistantMessageIdByResponseKey = new Map<string, string>();
  let nullTurnResponseIndex = 0;

  for (const timelineEntry of timelineEntries) {
    if (timelineEntry.kind !== "message") {
      continue;
    }
    const { message } = timelineEntry;
    if (message.role === "user") {
      nullTurnResponseIndex += 1;
      continue;
    }
    if (message.role !== "assistant") {
      continue;
    }

    const responseKey = message.turnId
      ? `turn:${message.turnId}`
      : `unkeyed:${nullTurnResponseIndex}`;
    lastAssistantMessageIdByResponseKey.set(responseKey, message.id);
  }

  return new Set(lastAssistantMessageIdByResponseKey.values());
}

interface TurnFold {
  turnId: TurnId;
  anchorEntryId: string;
  createdAt: string;
  hiddenEntryIds: ReadonlySet<string>;
  label: string;
}

/**
 * The session's running turn is authoritative when latestTurn briefly lags or
 * regresses behind it. Otherwise, the latest turn counts as unsettled while it
 * is still running (or has not recorded a completion). This is deliberately
 * keyed on turn lifecycle rather than transient working state: right after the
 * user sends a message, the previous turn is still the "active" one until the
 * server creates the new turn, and folding must not flicker through that window.
 */
function deriveUnsettledTurnId(
  latestTurn: TimelineLatestTurn | null,
  runningTurnId: TurnId | null,
): TurnId | null {
  if (runningTurnId !== null) {
    return runningTurnId;
  }
  if (!latestTurn) {
    return null;
  }
  const isSettled = latestTurn.completedAt !== null && latestTurn.state !== "running";
  return isSettled ? null : latestTurn.turnId;
}

/** The final assistant item is a reliable UI completion signal when the
 * provider's session/turn event is still crossing the websocket boundary. */
export function hasCompletedAssistantTail(
  timelineEntries: ReadonlyArray<TimelineEntry>,
  turnId: TurnId | null,
): boolean {
  if (turnId === null) return false;
  let lastTurnEntry: TimelineEntry | null = null;
  let hasTurnWork = false;
  let assistantMessageCount = 0;
  for (const entry of timelineEntries) {
    const entryTurnId =
      entry.kind === "message" && entry.message.role === "assistant"
        ? entry.message.turnId
        : entry.kind === "work"
          ? entry.entry.turnId
          : null;
    if (entryTurnId === turnId) {
      lastTurnEntry = entry;
      if (entry.kind === "work") hasTurnWork = true;
      if (entry.kind === "message" && entry.message.role === "assistant") {
        assistantMessageCount += 1;
      }
    }
  }
  return (
    lastTurnEntry?.kind === "message" &&
    lastTurnEntry.message.role === "assistant" &&
    !lastTurnEntry.message.streaming &&
    (hasTurnWork || assistantMessageCount > 1)
  );
}

/**
 * Settled turns fold their commentary and tool activity behind a
 * "Worked for ..." row anchored at the turn's first foldable entry; the
 * terminal assistant message stays visible below the fold.
 */
function deriveTurnFolds(input: {
  timelineEntries: ReadonlyArray<TimelineEntry>;
  terminalAssistantMessageIds: ReadonlySet<string>;
  latestTurn: TimelineLatestTurn | null;
  unsettledTurnId: TurnId | null;
}): ReadonlyMap<string, TurnFold> {
  interface TurnGroup {
    entries: Array<TimelineEntry>;
    terminalEntry: Extract<TimelineEntry, { kind: "message" }> | null;
    hasStreamingMessage: boolean;
    /**
     * The user message that kicked the turn off. Entry timestamps alone
     * undercount the duration (the first entry appears only once the
     * provider starts producing output), and a turn cut short by a steer may
     * hold a single instantaneous commentary message.
     */
    startBoundary: string | null;
  }
  const groupsByTurnId = new Map<TurnId, TurnGroup>();

  let pendingUserBoundary: string | null = null;
  for (const entry of input.timelineEntries) {
    if (entry.kind === "message" && entry.message.role === "user") {
      pendingUserBoundary = entry.message.createdAt;
      continue;
    }
    const turnId =
      entry.kind === "message" && entry.message.role === "assistant"
        ? (entry.message.turnId ?? null)
        : entry.kind === "work"
          ? (entry.entry.turnId ?? null)
          : null;
    if (!turnId) {
      continue;
    }
    let group = groupsByTurnId.get(turnId);
    if (!group) {
      group = {
        entries: [],
        terminalEntry: null,
        hasStreamingMessage: false,
        // Each user boundary starts at most one turn; a second turn after the
        // same user message (e.g. a steer-superseded continuation) falls back
        // to its own first entry.
        startBoundary: pendingUserBoundary,
      };
      pendingUserBoundary = null;
      groupsByTurnId.set(turnId, group);
    }
    group.entries.push(entry);
    if (entry.kind === "message") {
      if (input.terminalAssistantMessageIds.has(entry.message.id)) {
        group.terminalEntry = entry;
      }
      if (entry.message.streaming) {
        group.hasStreamingMessage = true;
      }
    }
  }

  const foldsByAnchorEntryId = new Map<string, TurnFold>();
  for (const [turnId, group] of groupsByTurnId) {
    if (turnId === input.unsettledTurnId) {
      continue;
    }
    if (group.hasStreamingMessage) {
      continue;
    }
    const hiddenEntryIds = new Set<string>();
    for (const entry of group.entries) {
      if (entry.id !== group.terminalEntry?.id) {
        hiddenEntryIds.add(entry.id);
      }
    }
    if (hiddenEntryIds.size === 0) {
      continue;
    }

    const firstEntry = group.entries[0];
    const lastEntry = group.entries.at(-1);
    if (!firstEntry || !lastEntry) {
      continue;
    }

    const isLatestInterruptedTurn =
      input.latestTurn?.turnId === turnId && input.latestTurn.state === "interrupted";
    // A turn cut short by a steer leaves trailing work entries behind its
    // terminal message — take whichever ended last.
    const lastEntryEnd =
      lastEntry.kind === "message" ? lastEntry.message.updatedAt : lastEntry.createdAt;
    const elapsedMs =
      input.latestTurn?.turnId === turnId &&
      input.latestTurn.startedAt &&
      input.latestTurn.completedAt
        ? computeElapsedMs(input.latestTurn.startedAt, input.latestTurn.completedAt)
        : computeElapsedMs(
            group.startBoundary ?? firstEntry.createdAt,
            maxIsoTimestamp(group.terminalEntry?.message.updatedAt ?? null, lastEntryEnd) ??
              lastEntryEnd,
          );
    const duration = elapsedMs !== null ? formatDuration(elapsedMs) : null;
    const label = isLatestInterruptedTurn
      ? duration
        ? `You stopped after ${duration}`
        : "You stopped this response"
      : duration
        ? `Worked for ${duration}`
        : "Worked";

    foldsByAnchorEntryId.set(firstEntry.id, {
      turnId,
      anchorEntryId: firstEntry.id,
      createdAt: firstEntry.createdAt,
      hiddenEntryIds,
      label,
    });
  }
  return foldsByAnchorEntryId;
}

/** Background agent status rows are not tool calls, so they keep their own row. */
function isAgentStatusWorkEntry(entry: WorkLogEntry): boolean {
  return entry.sourceActivityKind === "commander.agent.status";
}

/** A Commander turn whose messages are hidden from the visible timeline. */
export interface HiddenTurnStart {
  /** Unique per start: the id of the hidden prompt that began the turn. */
  readonly key: string;
  /** Null for a prompt-based start: the prompt has no turn id, and the divider does not need one. */
  readonly turnId: TurnId | null;
  readonly startedAt: string;
}

/** The message fields that deriveHiddenTurnStarts reads. */
export interface HiddenStartMessage {
  readonly id: string;
  readonly role: string;
  readonly hidden?: boolean | undefined;
  readonly createdAt: string;
}

type TimedHiddenTurnStart = HiddenTurnStart & { readonly ms: number };
const NO_HIDDEN_TURN_STARTS: ReadonlyArray<TimedHiddenTurnStart> = [];

// Status-based and hidden-only dividers use the same wake times.
function sortHiddenTurnStarts(
  turns: ReadonlyArray<HiddenTurnStart> | undefined,
): ReadonlyArray<TimedHiddenTurnStart> {
  if (!turns?.length) return NO_HIDDEN_TURN_STARTS;
  const starts: TimedHiddenTurnStart[] = [];
  for (const turn of turns) {
    const ms = Date.parse(turn.startedAt);
    if (Number.isFinite(ms)) starts.push({ ...turn, ms });
  }
  return starts.sort((a, b) => a.ms - b.ms);
}

/**
 * Every Commander-internal turn starts with a hidden user prompt, and every wake
 * has one. Its reply is hidden too, but a wake that only runs tools writes no
 * reply, so the reply cannot mark the start. The prompt is the start.
 */
export function deriveHiddenTurnStarts(
  messages: ReadonlyArray<HiddenStartMessage>,
): ReadonlyArray<HiddenTurnStart> {
  return messages.flatMap((message) =>
    message.hidden === true &&
    message.role === "user" &&
    Number.isFinite(Date.parse(message.createdAt))
      ? [{ key: message.id, turnId: null, startedAt: message.createdAt }]
      : [],
  );
}

/**
 * Finds agent-status entries that resume a Commander after its last settled
 * turn. An entry qualifies only when the reply before it is complete and no
 * running turn has started yet, and a later turn actually begins after it. The
 * returned ids mark where the divider goes, so it never lands inside a turn.
 */
function deriveContinuedWorkingEntryIds(
  timelineEntries: ReadonlyArray<TimelineEntry>,
  unsettledTurnId: TurnId | null,
  hiddenStarts: ReadonlyArray<TimedHiddenTurnStart>,
): ReadonlySet<string> {
  const ids = new Set<string>();
  // A hidden start has no turn id yet, so it always counts as a different turn.
  // A hidden turn that began after the status and no later than `untilMs` means
  // the status resumed the Commander. A turn already running before it does not.
  const hiddenTurnStartedWithin = (
    pending: { readonly turnId: TurnId; readonly ms: number },
    untilMs: number,
  ) =>
    hiddenStarts.some(
      (turn) => turn.turnId !== pending.turnId && turn.ms >= pending.ms && turn.ms <= untilMs,
    );
  // Turn of the last reply, while that reply is complete and its turn is not running.
  let settledTurnId: TurnId | null = null;
  // When that reply last changed, which is when it settled.
  let settledAtMs = Number.NaN;
  // The first agent-status entry after a settled reply. Later ones in the same run reuse it.
  let candidate: {
    readonly entryId: string;
    readonly turnId: TurnId;
    readonly ms: number;
  } | null = null;

  for (const entry of timelineEntries) {
    if (entry.kind === "message") {
      if (entry.message.role === "user") {
        // A hidden continuation that began before this user message still counts.
        if (candidate !== null && hiddenTurnStartedWithin(candidate, Date.parse(entry.createdAt))) {
          ids.add(candidate.entryId);
        }
        // A user message starts its own turn, so this run is not an agent resume.
        settledTurnId = null;
        candidate = null;
        continue;
      }
      if (entry.message.role !== "assistant") continue;
      const turnId = entry.message.turnId;
      // A later message from another turn confirms the status. One from the same
      // turn means the status arrived inside that turn, so it never gets a divider.
      if (candidate !== null && turnId !== null) {
        if (turnId !== candidate.turnId) ids.add(candidate.entryId);
        candidate = null;
      }
      settledTurnId =
        !entry.message.streaming && turnId !== null && turnId !== unsettledTurnId ? turnId : null;
      // A reply that was still streaming when a status arrived completes later
      // than that status, so the status is not after the reply has settled.
      settledAtMs = Date.parse(entry.message.updatedAt);
      continue;
    }

    if (entry.kind !== "work") continue;
    if (isAgentStatusWorkEntry(entry.entry)) {
      if (
        candidate === null &&
        settledTurnId !== null &&
        Date.parse(entry.createdAt) >= settledAtMs
      ) {
        candidate = {
          entryId: entry.id,
          turnId: settledTurnId,
          ms: Date.parse(entry.createdAt),
        };
      }
      continue;
    }
    const turnId = entry.entry.turnId ?? null;
    if (turnId !== null && turnId === unsettledTurnId) {
      // Work from the running turn: a status entry after this is inside that turn.
      settledTurnId = null;
    }
    if (candidate !== null && turnId !== null) {
      if (turnId !== candidate.turnId) ids.add(candidate.entryId);
      candidate = null;
    }
  }
  // A resumed turn can be hidden (Commander-internal), so no visible entry shows
  // it. Any hidden turn that began after the status still counts.
  if (candidate !== null && hiddenTurnStartedWithin(candidate, Number.POSITIVE_INFINITY)) {
    ids.add(candidate.entryId);
  }
  return ids;
}

/**
 * Finds the Commander wake turns that resume a settled Commander when no visible
 * agent status explains them. Agent outcomes go to the hidden inbox, so the wake
 * turn is the only sign of the resume. A reply resumes at most once, so a run of
 * wake turns with no visible message between them gets one divider, from its
 * first wake.
 */
function deriveHiddenResumes(
  timelineEntries: ReadonlyArray<TimelineEntry>,
  unsettledTurnId: TurnId | null,
  starts: ReadonlyArray<TimedHiddenTurnStart>,
): ReadonlyArray<TimedHiddenTurnStart> {
  if (starts.length === 0) return [];

  // Each wake wants the last message in timeline order at or before its start.
  // Walk backwards so even out-of-order timestamps and ties pick that message.
  // A message claims a suffix of the remaining (time-sorted) wakes just once.
  const replies: Array<Extract<TimelineEntry, { kind: "message" }>> = [];
  let wakeIndex = starts.length - 1;
  let latestStatusMs = Number.NEGATIVE_INFINITY;
  for (let index = timelineEntries.length - 1; index >= 0; index -= 1) {
    const entry = timelineEntries[index];
    if (entry?.kind === "work" && isAgentStatusWorkEntry(entry.entry)) {
      const ms = Date.parse(entry.createdAt);
      if (ms > latestStatusMs) latestStatusMs = ms;
    } else if (entry?.kind === "message" && wakeIndex >= 0) {
      const ms = Date.parse(entry.createdAt);
      let wake = starts[wakeIndex];
      while (wake && ms <= wake.ms) {
        replies[wakeIndex] = entry;
        wakeIndex -= 1;
        wake = starts[wakeIndex];
      }
    }
  }

  const resumes: TimedHiddenTurnStart[] = [];
  const resumedReplyIds = new Set<string>();

  for (const [index, turn] of starts.entries()) {
    const reply = replies[index];
    if (reply?.message.role !== "assistant") continue;
    const replyTurnId = reply.message.turnId;
    if (
      replyTurnId === null ||
      replyTurnId === unsettledTurnId ||
      reply.message.streaming ||
      Date.parse(reply.message.updatedAt) > turn.ms ||
      resumedReplyIds.has(reply.id)
    ) {
      continue;
    }
    // A status after that reply is explained by the status-based divider instead.
    if (latestStatusMs >= Date.parse(reply.createdAt)) continue;
    resumedReplyIds.add(reply.id);
    resumes.push(turn);
  }
  return resumes;
}

function summarizeToolGroup(entries: ReadonlyArray<WorkLogEntry>): string | null {
  const counts = new Map<string, number>();
  const changedFiles = new Set<string>();
  for (const entry of entries) {
    let action: string;
    if (entry.requestKind === "file-change" || entry.itemType === "file_change") {
      action = "Changed";
      for (const file of entry.changedFiles ?? []) changedFiles.add(file);
    } else if (entry.requestKind === "file-read" || entry.itemType === "image_view") {
      action = "Read";
    } else if (
      entry.requestKind === "command" ||
      entry.itemType === "command_execution" ||
      entry.command
    ) {
      action = "Ran";
    } else if (entry.itemType === "web_search") {
      action = "Searched the web";
    } else {
      action = "Used";
    }
    counts.set(action, (counts.get(action) ?? 0) + 1);
  }
  if (changedFiles.size > 0) {
    counts.set("Changed", changedFiles.size);
  }
  const labels = [...counts].map(([action, count]) => {
    if (action === "Changed" || action === "Read") {
      return `${action} ${count} ${count === 1 ? "file" : "files"}`;
    }
    if (action === "Ran") return `${action} ${count} ${count === 1 ? "command" : "commands"}`;
    if (action === "Searched the web") {
      return `${action} ${count} ${count === 1 ? "time" : "times"}`;
    }
    return `${action} ${count} ${count === 1 ? "tool" : "tools"}`;
  });
  if (labels.length === 0) return null;
  if (labels.length === 1) return labels[0] ?? null;
  if (labels.length === 2) return `${labels[0]} and ${labels[1]?.toLowerCase()}`;
  return `${labels.slice(0, -1).join(", ")}, and ${labels.at(-1)?.toLowerCase()}`;
}

export function deriveMessagesTimelineRows(input: {
  timelineEntries: ReadonlyArray<TimelineEntry>;
  latestTurn?: TimelineLatestTurn | null;
  runningTurnId?: TurnId | null;
  expandedTurnIds?: ReadonlySet<TurnId>;
  expandedWorkGroupIds?: ReadonlySet<string>;
  isWorking: boolean;
  activeTurnStartedAt: string | null;
  turnDiffSummaryByAssistantMessageId: ReadonlyMap<MessageId, TurnDiffSummary>;
  revertTurnCountByUserMessageId: ReadonlyMap<MessageId, number>;
  /** Set only for Commander threads; enables the continued-working divider. */
  commanderName?: string | null;
  /** Hidden Commander turns and when each began; they are absent from timelineEntries. */
  hiddenTurnStarts?: ReadonlyArray<HiddenTurnStart> | undefined;
}): MessagesTimelineRow[] {
  let nextRows: MessagesTimelineRow[] = [];
  const durationStartByMessageId = computeMessageDurationStart(
    input.timelineEntries.flatMap((entry) => (entry.kind === "message" ? [entry.message] : [])),
  );
  const terminalAssistantMessageIds = deriveTerminalAssistantMessageIds(input.timelineEntries);
  const visualRepliesByAssistantMessageId = new Map<string, WorkLogEntry[]>();
  let lookedUpTaggedVisualReply = false;
  let terminalAssistantByTurn: Map<TurnId, MessageId> | undefined;
  for (let index = 0; index < input.timelineEntries.length; index += 1) {
    const entry = input.timelineEntries[index];
    if (
      !entry ||
      entry.kind !== "work" ||
      entry.entry.toolName?.trim().toLowerCase() !== "html_render"
    ) {
      continue;
    }

    let targetAssistantId: MessageId | undefined;
    const turnId = entry.entry.turnId;
    if (turnId) {
      if (!lookedUpTaggedVisualReply) {
        // Avoid an index allocation for timelines with only one tagged visual reply.
        lookedUpTaggedVisualReply = true;
        const target = input.timelineEntries.find(
          (candidate): candidate is Extract<TimelineEntry, { kind: "message" }> =>
            candidate.kind === "message" &&
            candidate.message.role === "assistant" &&
            candidate.message.turnId === turnId &&
            terminalAssistantMessageIds.has(candidate.message.id),
        );
        targetAssistantId = target?.message.id;
      } else {
        if (!terminalAssistantByTurn) {
          terminalAssistantByTurn = new Map();
          for (const candidate of input.timelineEntries) {
            if (
              candidate.kind === "message" &&
              candidate.message.role === "assistant" &&
              candidate.message.turnId &&
              terminalAssistantMessageIds.has(candidate.message.id) &&
              !terminalAssistantByTurn.has(candidate.message.turnId)
            ) {
              terminalAssistantByTurn.set(candidate.message.turnId, candidate.message.id);
            }
          }
        }
        targetAssistantId = terminalAssistantByTurn.get(turnId);
      }
    } else {
      for (let nextIndex = index + 1; nextIndex < input.timelineEntries.length; nextIndex += 1) {
        const candidate = input.timelineEntries[nextIndex];
        if (!candidate) continue;
        if (candidate.kind === "message" && candidate.message.role === "user") break;
        if (
          candidate.kind === "message" &&
          candidate.message.role === "assistant" &&
          terminalAssistantMessageIds.has(candidate.message.id)
        ) {
          targetAssistantId = candidate.message.id;
          break;
        }
      }
    }

    if (targetAssistantId !== undefined) {
      const replies = visualRepliesByAssistantMessageId.get(targetAssistantId) ?? [];
      replies.push(entry.entry);
      visualRepliesByAssistantMessageId.set(targetAssistantId, replies);
    }
  }
  const unsettledTurnId = deriveUnsettledTurnId(
    input.latestTurn ?? null,
    input.runningTurnId ?? null,
  );
  // While the provider still reports a running turn, a finished assistant
  // paragraph is only commentary before the next tool call, not the end of the turn.
  const completedAssistantTail =
    !input.runningTurnId && hasCompletedAssistantTail(input.timelineEntries, unsettledTurnId);
  const effectiveUnsettledTurnId = completedAssistantTail ? null : unsettledTurnId;
  const commanderName = input.commanderName;
  const hiddenTurnStarts =
    commanderName != null ? sortHiddenTurnStarts(input.hiddenTurnStarts) : NO_HIDDEN_TURN_STARTS;
  const continuedWorkingEntryIds =
    commanderName != null
      ? deriveContinuedWorkingEntryIds(
          input.timelineEntries,
          effectiveUnsettledTurnId,
          hiddenTurnStarts,
        )
      : null;
  // Wake turns with no visible status have no entry to anchor to, so they are placed by time.
  const hiddenResumeDividers =
    commanderName != null
      ? deriveHiddenResumes(input.timelineEntries, effectiveUnsettledTurnId, hiddenTurnStarts).map(
          (resume) => ({
            ms: resume.ms,
            row: {
              kind: "continued-working" as const,
              id: `continued-working:hidden:${resume.key}`,
              createdAt: resume.startedAt,
              commanderName,
            },
          }),
        )
      : [];
  const hasVisibleStreamingAssistant =
    effectiveUnsettledTurnId !== null &&
    input.timelineEntries.some(
      (entry) =>
        entry.kind === "message" &&
        entry.message.role === "assistant" &&
        entry.message.turnId === effectiveUnsettledTurnId &&
        entry.message.streaming &&
        (entry.message.text?.trim().length ?? 0) > 0,
    );
  const foldsByAnchorEntryId = deriveTurnFolds({
    timelineEntries: input.timelineEntries,
    terminalAssistantMessageIds,
    latestTurn: input.latestTurn ?? null,
    unsettledTurnId: effectiveUnsettledTurnId,
  });
  const collapsedEntryIds = new Set<string>();
  for (const fold of foldsByAnchorEntryId.values()) {
    if (!input.expandedTurnIds?.has(fold.turnId)) {
      for (const entryId of fold.hiddenEntryIds) {
        collapsedEntryIds.add(entryId);
      }
    }
  }

  for (let index = 0; index < input.timelineEntries.length; index += 1) {
    const timelineEntry = input.timelineEntries[index];
    if (!timelineEntry) {
      continue;
    }

    const turnFold = foldsByAnchorEntryId.get(timelineEntry.id);
    if (turnFold) {
      nextRows.push({
        kind: "turn-fold",
        id: `turn-fold:${turnFold.turnId}`,
        createdAt: turnFold.createdAt,
        turnId: turnFold.turnId,
        label: turnFold.label,
        expanded: input.expandedTurnIds?.has(turnFold.turnId) ?? false,
      });
    }

    // Placed before the collapsed check so the divider stays visible even when
    // its agent-status entry sits inside a folded earlier turn.
    if (input.commanderName != null && continuedWorkingEntryIds?.has(timelineEntry.id) === true) {
      nextRows.push({
        kind: "continued-working",
        id: `continued-working:${timelineEntry.id}`,
        createdAt: timelineEntry.createdAt,
        commanderName: input.commanderName,
      });
    }

    if (collapsedEntryIds.has(timelineEntry.id)) {
      continue;
    }

    if (timelineEntry.kind === "work" && isAgentStatusWorkEntry(timelineEntry.entry)) {
      nextRows.push({
        kind: "agent-status",
        id: `agent-status:${timelineEntry.id}`,
        createdAt: timelineEntry.createdAt,
        label: timelineEntry.entry.label,
        detail: timelineEntry.entry.detail ?? null,
        tone: timelineEntry.entry.tone,
      });
      continue;
    }

    if (timelineEntry.kind === "work") {
      const groupedEntries = [timelineEntry.entry];
      let cursor = index + 1;
      while (cursor < input.timelineEntries.length) {
        const nextEntry = input.timelineEntries[cursor];
        if (
          !nextEntry ||
          nextEntry.kind !== "work" ||
          isAgentStatusWorkEntry(nextEntry.entry) ||
          collapsedEntryIds.has(nextEntry.id) ||
          foldsByAnchorEntryId.has(nextEntry.id)
        ) {
          break;
        }
        groupedEntries.push(nextEntry.entry);
        cursor += 1;
      }
      const visibleGroupedEntries = groupedEntries.filter(
        (entry) =>
          !workEntryIndicatesToolNeutralStatus(entry) || entry.toolLifecycleStatus === "inProgress",
      );
      if (visibleGroupedEntries.length > 0) {
        const activeEntry =
          visibleGroupedEntries.findLast(
            (entry) =>
              entry.toolLifecycleStatus === "inProgress" &&
              effectiveUnsettledTurnId !== null &&
              entry.turnId === effectiveUnsettledTurnId,
          ) ?? null;
        const groupId = `work-group:${timelineEntry.id}`;
        nextRows.push({
          kind: "work-activity",
          id: `work-activity:${timelineEntry.id}`,
          createdAt: timelineEntry.createdAt,
          groupId,
          groupedEntries: visibleGroupedEntries,
          activeEntry,
          summary: summarizeToolGroup(visibleGroupedEntries),
          expanded: input.expandedWorkGroupIds?.has(groupId) ?? false,
        });
      }
      index = cursor - 1;
      continue;
    }

    if (timelineEntry.kind === "proposed-plan") {
      nextRows.push({
        kind: "proposed-plan",
        id: timelineEntry.id,
        createdAt: timelineEntry.createdAt,
        proposedPlan: timelineEntry.proposedPlan,
      });
      continue;
    }

    const assistantTurnStillInProgress =
      timelineEntry.message.role === "assistant" &&
      effectiveUnsettledTurnId !== null &&
      timelineEntry.message.turnId === effectiveUnsettledTurnId;

    const durationStart =
      durationStartByMessageId.get(timelineEntry.message.id) ?? timelineEntry.message.createdAt;

    // While the turn is still running, the latest assistant message is only
    // provisionally terminal — withhold the metadata row until the turn
    // settles so commentary doesn't flash timestamps mid-work.
    const showAssistantMeta =
      timelineEntry.message.role === "assistant" &&
      terminalAssistantMessageIds.has(timelineEntry.message.id) &&
      !assistantTurnStillInProgress;

    nextRows.push({
      kind: "message",
      id: timelineEntry.id,
      createdAt: timelineEntry.createdAt,
      message: timelineEntry.message,
      durationStart,
      showAssistantMeta,
      showAssistantCopyButton: showAssistantMeta,
      assistantCopyStreaming: timelineEntry.message.streaming || assistantTurnStillInProgress,
      assistantTurnDiffSummary:
        timelineEntry.message.role === "assistant"
          ? input.turnDiffSummaryByAssistantMessageId.get(timelineEntry.message.id)
          : undefined,
      visualReplyEntries:
        timelineEntry.message.role === "assistant" &&
        terminalAssistantMessageIds.has(timelineEntry.message.id)
          ? visualRepliesByAssistantMessageId.get(timelineEntry.message.id)
          : undefined,
      revertTurnCount:
        timelineEntry.message.role === "user"
          ? input.revertTurnCountByUserMessageId.get(timelineEntry.message.id)
          : undefined,
    });
  }

  // Wakes are time-sorted. Insert all due dividers before the first qualifying
  // row without repeatedly scanning or splicing the already-built timeline.
  if (hiddenResumeDividers.length > 0) {
    const visibleRows = nextRows;
    nextRows = [];
    let index = 0;
    let divider = hiddenResumeDividers[index];
    for (const row of visibleRows) {
      if (divider) {
        const ms = Date.parse(row.createdAt ?? "");
        while (divider && divider.ms <= ms) {
          nextRows.push(divider.row);
          index += 1;
          divider = hiddenResumeDividers[index];
        }
      }
      nextRows.push(row);
    }
    while (divider) {
      nextRows.push(divider.row);
      index += 1;
      divider = hiddenResumeDividers[index];
    }
  }

  if (input.isWorking && !completedAssistantTail && !hasVisibleStreamingAssistant) {
    const latestUserMessageAt = input.timelineEntries.findLast(
      (entry) => entry.kind === "message" && entry.message.role === "user",
    );
    nextRows.push({
      kind: "working",
      id: "working-indicator-row",
      createdAt:
        input.activeTurnStartedAt ??
        (latestUserMessageAt?.kind === "message" ? latestUserMessageAt.createdAt : null),
    });
  }

  return nextRows;
}

export function computeStableMessagesTimelineRows(
  rows: MessagesTimelineRow[],
  previous: StableMessagesTimelineRowsState,
): StableMessagesTimelineRowsState {
  const next = new Map<string, MessagesTimelineRow>();
  let anyChanged = rows.length !== previous.byId.size;

  const result = rows.map((row, index) => {
    const prevRow = previous.byId.get(row.id);
    const nextRow = prevRow && isRowUnchanged(prevRow, row) ? prevRow : row;
    next.set(row.id, nextRow);
    if (!anyChanged && previous.result[index] !== nextRow) {
      anyChanged = true;
    }
    return nextRow;
  });

  return anyChanged ? { byId: next, result } : previous;
}

/** Shallow field comparison per row variant — avoids deep equality cost. */
function isRowUnchanged(a: MessagesTimelineRow, b: MessagesTimelineRow): boolean {
  if (a.kind !== b.kind || a.id !== b.id) return false;

  switch (a.kind) {
    case "working":
      return a.createdAt === (b as typeof a).createdAt;

    case "turn-fold": {
      const bf = b as typeof a;
      return a.createdAt === bf.createdAt && a.label === bf.label && a.expanded === bf.expanded;
    }

    case "proposed-plan":
      return a.proposedPlan === (b as typeof a).proposedPlan;

    case "continued-working":
      return (
        a.createdAt === (b as typeof a).createdAt &&
        a.commanderName === (b as typeof a).commanderName
      );

    case "agent-status": {
      const bs = b as typeof a;
      return (
        a.createdAt === bs.createdAt &&
        a.label === bs.label &&
        a.detail === bs.detail &&
        a.tone === bs.tone
      );
    }

    case "work-activity": {
      const bw = b as typeof a;
      return (
        a.createdAt === bw.createdAt &&
        a.groupId === bw.groupId &&
        a.expanded === bw.expanded &&
        a.summary === bw.summary &&
        Equal.equals(a.activeEntry, bw.activeEntry) &&
        Equal.equals(a.groupedEntries, bw.groupedEntries)
      );
    }

    case "message": {
      const bm = b as typeof a;
      return (
        a.message === bm.message &&
        a.durationStart === bm.durationStart &&
        a.showAssistantMeta === bm.showAssistantMeta &&
        a.showAssistantCopyButton === bm.showAssistantCopyButton &&
        a.assistantCopyStreaming === bm.assistantCopyStreaming &&
        a.assistantTurnDiffSummary === bm.assistantTurnDiffSummary &&
        Equal.equals(a.visualReplyEntries ?? [], bm.visualReplyEntries ?? []) &&
        a.revertTurnCount === bm.revertTurnCount
      );
    }
  }
}

/**
 * The Claude Code adapter reports a tool call as a `dynamic_tool_call` whose
 * only identifier is `title` (the Claude tool name, for example "Bash"); it
 * sends no `toolName`. Sparky's own tools do carry `toolName`.
 */
export function resolveWorkEntryToolKey(entry: {
  readonly toolName?: string | undefined;
  readonly toolTitle?: string | undefined;
  readonly itemType?: string | undefined;
}): string | undefined {
  if (entry.toolName) return entry.toolName;
  return entry.itemType === "dynamic_tool_call" ? entry.toolTitle : undefined;
}

const CLAUDE_CODE_TOOL_HEADINGS: Readonly<Record<string, string>> = {
  bash: "Run command",
  read: "Read file",
  edit: "Edit file",
  multiedit: "Edit file",
  write: "Write file",
  grep: "Search files",
  glob: "Find files",
  task: "Run subagent",
  agent: "Run subagent",
  todowrite: "Update to-do list",
  webfetch: "Fetch web page",
  websearch: "Search the web",
  notebookedit: "Edit notebook",
};

/** Readable label for a Claude Code tool name, or undefined for an unknown tool. */
export function claudeCodeToolHeading(toolKey: string | undefined): string | undefined {
  return toolKey ? CLAUDE_CODE_TOOL_HEADINGS[toolKey.trim().toLowerCase()] : undefined;
}
