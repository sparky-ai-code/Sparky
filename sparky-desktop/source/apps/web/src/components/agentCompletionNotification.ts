import type {
  OrchestrationLatestTurn,
  OrchestrationSession,
  OrchestrationThreadActivity,
  OrchestrationThreadShell,
  TurnId,
} from "@sparky/contracts";
import {
  derivePendingApprovals,
  derivePendingUserInputs,
  isLatestTurnSettled,
} from "../session-logic";

export const AGENT_NOTIFICATION_MAX_CHARS = 280;
export const AGENT_NOTIFICATION_FALLBACK_BODY = "Task completed.";
export const AGENT_NOTIFICATION_FAILURE_FALLBACK = "The run stopped with an error.";
export const AGENT_ATTENTION_APPROVAL_FALLBACK = "Needs your approval to run a tool";
export const AGENT_ATTENTION_INPUT_FALLBACK = "Has a question for you";

const OPEN_FENCE_PATTERN = /^(`{3,}|~{3,})/;
const CLOSE_FENCE_PATTERN = /^(`{3,}|~{3,})\s*$/;
const HORIZONTAL_RULE_PATTERN = /^([-*_])(\s*\1){2,}$/;
const TABLE_SEPARATOR_PATTERN = /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/;
const HEADING_PATTERN = /^#{1,6}\s+/;
const BULLET_PATTERN = /^[-*+]\s+/;
const ORDERED_PATTERN = /^(\d+)[.)]\s+/;

// A link destination may contain one level of balanced parentheses, e.g.
// https://en.wikipedia.org/wiki/Foo_(bar).
const LINK_DESTINATION = String.raw`\((?:[^()]|\([^()]*\))*\)`;
const IMAGE_PATTERN = new RegExp(String.raw`!\[([^\]]*)\]${LINK_DESTINATION}`, "g");
const LINK_PATTERN = new RegExp(String.raw`\[([^\]]+)\]${LINK_DESTINATION}`, "g");

/**
 * Turns inline markdown into the text a reader would see: links keep their
 * label, emphasis markers go. Code spans are held out of every other rule so
 * their contents stay literal, including things like `Promise<Result>`.
 */
function inlineMarkdownToPlain(text: string): string {
  const codeSpans: Array<string> = [];
  const withPlaceholders = text.replace(/`([^`]+)`/g, (_match, code: string) => {
    codeSpans.push(code);
    return `\u0000${codeSpans.length - 1}\u0000`;
  });
  return withPlaceholders
    .replace(IMAGE_PATTERN, "$1")
    .replace(LINK_PATTERN, "$1")
    .replace(/<(https?:\/\/[^>\s]+)>/g, "$1")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/~~(.+?)~~/g, "$1")
    .replace(/(^|[\s(])\*(?!\s)(.+?)\*(?=[\s).,;:!?]|$)/g, "$1$2")
    .replace(/(^|[\s(])_(?!\s)(.+?)_(?=[\s).,;:!?]|$)/g, "$1$2")
    .replace(/<\/?[a-zA-Z][^>]*>/g, "")
    .replace(/\\([\\`*_{}[\]()#+\-.!|~])/g, "$1")
    .replace(/\u0000(\d+)\u0000/g, (_match, index: string) => codeSpans[Number(index)] ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

interface PlainLine {
  readonly prefix: string;
  // Raw markdown text. Paragraph continuations are joined before inline
  // conversion, so a link that the source wrapped across lines still converts.
  text: string;
  // Already plain (code and table cells), so inline conversion is skipped.
  readonly plain: boolean;
}

function* markdownLines(markdown: string): Generator<string> {
  const newline = /\r\n?|\n/g;
  let start = 0;
  for (let match = newline.exec(markdown); match !== null; match = newline.exec(markdown)) {
    yield markdown.slice(start, match.index);
    start = newline.lastIndex;
  }
  yield markdown.slice(start);
}

function* markdownPlainLines(markdown: string): Generator<PlainLine> {
  // A paragraph can extend across several raw lines (even within a link).
  // Do not emit it until the next entry or a boundary makes it final.
  let pending: PlainLine | null = null;
  let fence: { readonly marker: string; readonly length: number } | null = null;

  for (const rawLine of markdownLines(markdown)) {
    const line = rawLine.trim();
    if (fence !== null) {
      const closing = CLOSE_FENCE_PATTERN.exec(line)?.[1];
      if (closing !== undefined && closing[0] === fence.marker && closing.length >= fence.length) {
        fence = null;
      } else if (line.length > 0) {
        yield { prefix: "", text: line, plain: true };
      }
      continue;
    }

    const opening = OPEN_FENCE_PATTERN.exec(line)?.[1];
    if (opening !== undefined) {
      if (pending !== null) yield pending;
      pending = null;
      fence = { marker: opening[0] ?? "", length: opening.length };
      continue;
    }
    if (
      line.length === 0 ||
      HORIZONTAL_RULE_PATTERN.test(line) ||
      TABLE_SEPARATOR_PATTERN.test(line)
    ) {
      if (pending !== null) yield pending;
      pending = null;
      continue;
    }

    if (HEADING_PATTERN.test(line)) {
      if (pending !== null) yield pending;
      pending = null;
      yield { prefix: "", text: line.replace(HEADING_PATTERN, ""), plain: false };
      continue;
    }

    if (line.startsWith("|")) {
      if (pending !== null) yield pending;
      pending = null;
      const cells = line
        .split("|")
        .map((cell) => inlineMarkdownToPlain(cell))
        .filter((cell) => cell.length > 0);
      if (cells.length > 0) yield { prefix: "", text: cells.join(" · "), plain: true };
      continue;
    }

    const quoteStripped = line.replace(/^>\s?/, "");
    const bulletMatch = BULLET_PATTERN.exec(quoteStripped);
    const orderedMatch = ORDERED_PATTERN.exec(quoteStripped);
    if (bulletMatch || orderedMatch) {
      if (pending !== null) yield pending;
      pending = bulletMatch
        ? { prefix: "• ", text: quoteStripped.slice(bulletMatch[0].length), plain: false }
        : {
            prefix: `${orderedMatch![1]}. `,
            text: quoteStripped.slice(orderedMatch![0].length),
            plain: false,
          };
    } else if (pending !== null) {
      pending.text = `${pending.text} ${quoteStripped}`;
    } else {
      pending = { prefix: "", text: quoteStripped, plain: false };
    }
  }

  if (pending !== null) yield pending;
}

function formatMarkdownPlainText(markdown: string, stopAfter: number): string {
  const lines: string[] = [];
  let length = 0;
  for (const entry of markdownPlainLines(markdown)) {
    const text = entry.plain ? entry.text : inlineMarkdownToPlain(entry.text);
    if (text.length === 0) continue;
    length += (lines.length === 0 ? 0 : 1) + entry.prefix.length + text.length;
    lines.push(`${entry.prefix}${text}`);
    // The caller can now apply its existing word-boundary truncation without
    // formatting any more paragraphs. An equal length still needs a check:
    // another nonempty line would require adding the ellipsis.
    if (length > stopAfter) break;
  }
  return lines.join("\n");
}

/** Plain Markdown text with paragraphs, lists, and headings kept on separate lines. */
export function markdownToPlainText(markdown: string): string {
  return formatMarkdownPlainText(markdown, Number.POSITIVE_INFINITY);
}

/** Cuts text to at most maxChars, ending with an ellipsis that counts toward the limit. */
function truncateAtWordBoundary(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  // One character is reserved for the ellipsis so the result never exceeds maxChars.
  const budget = maxChars - 1;
  const cut = text.slice(0, budget);
  const lastSpace = cut.lastIndexOf(" ");
  const base = lastSpace > budget * 0.6 ? cut.slice(0, lastSpace) : cut;
  return `${base.replace(/[\s.,;:]+$/, "")}…`;
}

/** Body text for a completed reply: plain text, paragraph breaks kept, length capped. */
export function buildAgentNotificationBody(text: string): string {
  const plain = formatMarkdownPlainText(text, AGENT_NOTIFICATION_MAX_CHARS);
  if (plain.length === 0) return AGENT_NOTIFICATION_FALLBACK_BODY;
  return truncateAtWordBoundary(plain, AGENT_NOTIFICATION_MAX_CHARS);
}

/** Body text for a failed turn, using the provider's error message when one exists. */
export function buildAgentFailureNotificationBody(lastError: string | null): string {
  const prefix = "Failed: ";
  const detail =
    lastError === null
      ? ""
      : formatMarkdownPlainText(lastError, AGENT_NOTIFICATION_MAX_CHARS - prefix.length);
  const message = detail.length > 0 ? detail : AGENT_NOTIFICATION_FAILURE_FALLBACK;
  return truncateAtWordBoundary(`${prefix}${message}`, AGENT_NOTIFICATION_MAX_CHARS);
}

export function resolveAssistantMessageForTurn<
  T extends { readonly role: string; readonly turnId?: TurnId | null | undefined },
>(messages: ReadonlyArray<T>, turnId: TurnId): T | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.role === "assistant" && message.turnId === turnId) {
      return message;
    }
  }
  return null;
}

/** Per-thread memory of the last latest-turn state seen, used to detect newly finished turns. */
export interface TurnTrackingState {
  readonly turnId: TurnId | null;
  readonly settled: boolean;
  readonly announcedTurnId: TurnId | null;
}

export type TurnOutcome =
  | { readonly kind: "completed"; readonly turnId: TurnId }
  | { readonly kind: "failed"; readonly turnId: TurnId; readonly lastError: string | null };

type TurnTrackingInput = {
  readonly latestTurn: OrchestrationLatestTurn | null;
  readonly session: Pick<OrchestrationSession, "status" | "activeTurnId" | "lastError"> | null;
};

/**
 * Advances tracking for one thread and reports a finished turn when one
 * settles. The first observation only records state, so opening the app does
 * not replay old completions. A turn is announced at most once.
 */
export function advanceTurnTracking(
  previous: TurnTrackingState | null,
  input: TurnTrackingInput,
): { readonly state: TurnTrackingState; readonly outcome: TurnOutcome | null } {
  const turnId = input.latestTurn?.turnId ?? null;
  const settled = isLatestTurnSettled(input.latestTurn, input.session);
  const state: TurnTrackingState = {
    turnId,
    settled,
    announcedTurnId: previous?.announcedTurnId ?? null,
  };

  if (previous === null || turnId === null || !settled) {
    return { state, outcome: null };
  }

  const finishedNow = turnId !== previous.turnId || !previous.settled;
  if (!finishedNow || state.announcedTurnId === turnId) {
    return { state, outcome: null };
  }

  const announced: TurnTrackingState = { ...state, announcedTurnId: turnId };
  const latestTurn = input.latestTurn;
  if (latestTurn?.state === "completed") {
    return { state: announced, outcome: { kind: "completed", turnId } };
  }
  if (latestTurn?.state === "error") {
    return {
      state: announced,
      outcome: { kind: "failed", turnId, lastError: input.session?.lastError ?? null },
    };
  }
  // Interrupted turns were stopped by the user, so they are not announced.
  return { state: announced, outcome: null };
}

/** What a thread is blocked on, as the sidebar flags report it. */
export type AgentAttentionKind = "approval" | "input";

/** Per-thread memory of the last blocked-on-user flags seen. */
export interface AttentionTrackingState {
  readonly approval: boolean;
  readonly input: boolean;
}

/**
 * Reports a thread that has just started waiting on the user: a flag going from
 * false to true. A request that stays open is reported once, and a new request
 * after the flag cleared is reported again. The first observation only records
 * state, so opening the app does not replay requests that were already waiting.
 * If both flags rise in the same step, approval wins; the question is still
 * shown in the thread.
 */
export function advanceAttentionTracking(
  previous: AttentionTrackingState | null,
  shell: Pick<OrchestrationThreadShell, "hasPendingApprovals" | "hasPendingUserInput">,
): { readonly state: AttentionTrackingState; readonly attention: AgentAttentionKind | null } {
  const state: AttentionTrackingState = {
    approval: shell.hasPendingApprovals,
    input: shell.hasPendingUserInput,
  };
  if (previous === null) return { state, attention: null };
  if (state.approval && !previous.approval) return { state, attention: "approval" };
  if (state.input && !previous.input) return { state, attention: "input" };
  return { state, attention: null };
}

/**
 * Body text for a thread waiting on the user. Names the pending command or
 * question when the thread's activity is already loaded, otherwise uses a
 * generic line. Capped at the same length as reply bodies.
 */
export function buildAgentAttentionBody(
  kind: AgentAttentionKind,
  activities: ReadonlyArray<OrchestrationThreadActivity>,
): string {
  if (kind === "approval") {
    // The command is literal text, so it is not run through Markdown conversion:
    // `cat __init__.py` must keep its underscores.
    const detail = derivePendingApprovals(activities).at(-1)?.detail;
    const plain = detail ? detail.replace(/\s+/g, " ").trim() : "";
    const text =
      plain.length > 0 ? `Needs your approval to run ${plain}` : AGENT_ATTENTION_APPROVAL_FALLBACK;
    return truncateAtWordBoundary(text, AGENT_NOTIFICATION_MAX_CHARS);
  }
  const question = derivePendingUserInputs(activities).at(-1)?.questions[0]?.question;
  const plain = question ? markdownToPlainText(question) : "";
  const text =
    plain.length > 0 ? `Has a question for you: ${plain}` : AGENT_ATTENTION_INPUT_FALLBACK;
  return truncateAtWordBoundary(text, AGENT_NOTIFICATION_MAX_CHARS);
}
