import type { OrchestrationLatestTurn, OrchestrationSession, TurnId } from "@sparky/contracts";
import { isLatestTurnSettled } from "../session-logic";

export const AGENT_NOTIFICATION_MAX_CHARS = 280;
export const AGENT_NOTIFICATION_FALLBACK_BODY = "Task completed.";
export const AGENT_NOTIFICATION_FAILURE_FALLBACK = "The run stopped with an error.";

const FENCE_PATTERN = /^(```|~~~)/;
const HORIZONTAL_RULE_PATTERN = /^([-*_])(\s*\1){2,}$/;
const TABLE_SEPARATOR_PATTERN = /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/;
const HEADING_PATTERN = /^#{1,6}\s+/;
const BULLET_PATTERN = /^[-*+]\s+/;
const ORDERED_PATTERN = /^(\d+)[.)]\s+/;

/** Turns inline markdown into the text a reader would see: links keep their label, emphasis markers go. */
function inlineMarkdownToPlain(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<(https?:\/\/[^>\s]+)>/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/~~(.+?)~~/g, "$1")
    .replace(/(^|[\s(])\*(?!\s)(.+?)\*(?=[\s).,;:!?]|$)/g, "$1$2")
    .replace(/(^|[\s(])_(?!\s)(.+?)_(?=[\s).,;:!?]|$)/g, "$1$2")
    .replace(/<\/?[a-zA-Z][^>]*>/g, "")
    .replace(/\\([\\`*_{}[\]()#+\-.!|~])/g, "$1")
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

/**
 * Converts an agent reply to plain text for a native notification. Hard line
 * breaks inside a paragraph are joined into one line so the OS can wrap them;
 * blank lines, list items and headings stay as separate lines.
 */
export function markdownToPlainText(markdown: string): string {
  const lines: Array<PlainLine> = [];
  let inFence = false;
  // True when the last line is a paragraph that a following plain line continues.
  let continuable = false;

  for (const rawLine of markdown.replace(/\r\n?/g, "\n").split("\n")) {
    const line = rawLine.trim();

    if (FENCE_PATTERN.test(line)) {
      inFence = !inFence;
      continuable = false;
      continue;
    }
    if (inFence) {
      if (line.length > 0) lines.push({ prefix: "", text: line, plain: true });
      continuable = false;
      continue;
    }
    if (line.length === 0) {
      continuable = false;
      continue;
    }
    if (HORIZONTAL_RULE_PATTERN.test(line) || TABLE_SEPARATOR_PATTERN.test(line)) {
      continuable = false;
      continue;
    }

    if (HEADING_PATTERN.test(line)) {
      lines.push({ prefix: "", text: line.replace(HEADING_PATTERN, ""), plain: false });
      continuable = false;
      continue;
    }

    if (line.startsWith("|")) {
      const cells = line
        .split("|")
        .map((cell) => inlineMarkdownToPlain(cell))
        .filter((cell) => cell.length > 0);
      if (cells.length > 0) lines.push({ prefix: "", text: cells.join(" · "), plain: true });
      continuable = false;
      continue;
    }

    const quoteStripped = line.replace(/^>\s?/, "");
    const bulletMatch = BULLET_PATTERN.exec(quoteStripped);
    const orderedMatch = ORDERED_PATTERN.exec(quoteStripped);
    if (bulletMatch) {
      lines.push({
        prefix: "• ",
        text: quoteStripped.slice(bulletMatch[0].length),
        plain: false,
      });
      continuable = true;
      continue;
    }
    if (orderedMatch) {
      lines.push({
        prefix: `${orderedMatch[1]}. `,
        text: quoteStripped.slice(orderedMatch[0].length),
        plain: false,
      });
      continuable = true;
      continue;
    }

    const previous = lines[lines.length - 1];
    if (continuable && previous !== undefined) {
      previous.text = `${previous.text} ${quoteStripped}`;
    } else {
      lines.push({ prefix: "", text: quoteStripped, plain: false });
    }
    continuable = true;
  }

  return lines
    .map((entry) => {
      const text = entry.plain ? entry.text : inlineMarkdownToPlain(entry.text);
      return text.length === 0 ? "" : `${entry.prefix}${text}`;
    })
    .filter((line) => line.length > 0)
    .join("\n");
}

function truncateAtWordBoundary(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const cut = text.slice(0, maxChars);
  const lastSpace = cut.lastIndexOf(" ");
  const base = lastSpace > maxChars * 0.6 ? cut.slice(0, lastSpace) : cut;
  return `${base.replace(/[\s.,;:]+$/, "")}…`;
}

/** Body text for a completed reply: plain text, paragraph breaks kept, length capped. */
export function buildAgentNotificationBody(text: string): string {
  const plain = markdownToPlainText(text);
  if (plain.length === 0) return AGENT_NOTIFICATION_FALLBACK_BODY;
  return truncateAtWordBoundary(plain, AGENT_NOTIFICATION_MAX_CHARS);
}

/** Body text for a failed turn, using the provider's error message when one exists. */
export function buildAgentFailureNotificationBody(lastError: string | null): string {
  const detail = lastError === null ? "" : markdownToPlainText(lastError);
  const message = detail.length > 0 ? detail : AGENT_NOTIFICATION_FAILURE_FALLBACK;
  return truncateAtWordBoundary(`Failed: ${message}`, AGENT_NOTIFICATION_MAX_CHARS);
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
