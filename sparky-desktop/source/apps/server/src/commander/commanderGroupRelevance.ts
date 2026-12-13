/**
 * Pure rules for Commander groups: which Commanders answer a group message, the
 * one-line acknowledgment, and the prompt a Commander gets for the task.
 *
 * A Commander answers only when the message clearly relates to what it does.
 * "What it does" is its name and its thread title. A bare greeting or an
 * unrelated remark gets no answer from any Commander.
 *
 * @module commander/commanderGroupRelevance
 */

/** Words too common to say anything about a Commander's work. */
const STOP_WORDS: ReadonlySet<string> = new Set([
  "about", "after", "again", "all", "also", "and", "any", "are", "back", "can", "could",
  "do", "does", "for", "from", "get", "give", "going", "got", "have", "how", "into",
  "its", "just", "let", "like", "make", "need", "not", "now", "our", "out", "please",
  "should", "some", "that", "the", "their", "them", "then", "there", "these", "they",
  "this", "those", "try", "use", "want", "was", "way", "what", "when", "where", "which",
  "while", "will", "with", "would", "you", "your", "agent", "commander", "thanks",
  "thank", "hey", "hi", "hello", "okay", "yeah", "yes", "sure", "well", "much",
]);

const MIN_WORD_CHARS = 3;

/** Lower-case words of at least three letters, minus stop words. */
export function meaningfulWords(text: string): Set<string> {
  const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const out = new Set<string>();
  for (const word of words) {
    if (word.length >= MIN_WORD_CHARS && !STOP_WORDS.has(word)) out.add(word);
  }
  return out;
}

/** Escape a string for use inside a RegExp. */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Whether the message names this Commander, as a whole word. */
export function mentionsName(message: string, name: string): boolean {
  const trimmed = name.trim();
  if (trimmed.length === 0) return false;
  return new RegExp(`(^|[^a-z0-9])${escapeRegExp(trimmed.toLowerCase())}($|[^a-z0-9])`).test(
    message.toLowerCase(),
  );
}

export interface CommanderFocus {
  /** Display name of the Commander. */
  readonly name: string;
  /** Thread title, which says what the Commander works on. */
  readonly title: string;
}

/**
 * True when the group message clearly relates to this Commander's work.
 *
 * Rules, in order:
 * 1. A message that names the Commander is always relevant.
 * 2. Otherwise the message must share words with the Commander's focus. Two
 *    shared words are needed, or one when the focus has only one word.
 */
export function isRelevantToCommander(message: string, focus: CommanderFocus): boolean {
  if (mentionsName(message, focus.name)) return true;
  const focusWords = meaningfulWords(`${focus.name} ${focus.title}`);
  if (focusWords.size === 0) return false;
  const messageWords = meaningfulWords(message);
  let shared = 0;
  for (const word of focusWords) {
    if (messageWords.has(word)) shared += 1;
  }
  const needed = Math.min(2, focusWords.size);
  return shared >= needed;
}

/** Short casual acknowledgments. None names the Commander, so they never read as a role announcement. */
export const ACK_LINES: readonly string[] = [
  "On it, doing that now",
  "Taking care of that",
  "Got it, on it",
  "Sure, I'm on that",
  "Taking that on now",
  "On it",
];

/** A stable hash, so the same message always gets the same acknowledgment for a Commander. */
function hashString(text: string): number {
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) | 0;
  }
  return Math.abs(hash);
}

/** Pick one acknowledgment line. `seed` is usually the user's message id. */
export function pickAckLine(seed: string): string {
  return ACK_LINES[hashString(seed) % ACK_LINES.length] ?? ACK_LINES[0] ?? "On it";
}

/** The prompt a Commander gets for a group task. Its reply is the group's result. */
export function buildGroupTaskPrompt(userText: string): string {
  return [
    "The user sent this message to a group chat that you are in:",
    `"""${userText}"""`,
    "",
    "If the message is yours to act on, do the work. Then reply with one or two short, plain sentences",
    "that say what happened or what you found. Do not describe your tool use or your steps.",
    "Do not mention that you are an agent.",
  ].join("\n");
}

/** Text of a reply that carries the result. Long replies are cut so the group stays readable. */
export const MAX_GROUP_REPLY_CHARS = 1_000;

export function cleanGroupReply(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= MAX_GROUP_REPLY_CHARS) return trimmed;
  return `${trimmed.slice(0, MAX_GROUP_REPLY_CHARS).trimEnd()}...`;
}

/** Shown when the work fails. It names no internal error. */
export const GROUP_FAILURE_LINE = "I couldn't finish that one.";
