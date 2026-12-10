import type {
  OrchestrationMessage,
  OrchestrationProposedPlan,
  OrchestrationThreadActivity,
} from "@sparky/contracts";

/**
 * Pure transcript builder for "Copy thread as Markdown" / "Save as .md…".
 *
 * Output layout:
 *   # <title>
 *   - **Model:** ...
 *   - **Branch:** ...
 *
 *   ## You / ## Assistant turns, in conversation order.
 *   Attachment names for a message listed in an `_Attachments: …_` line under its text.
 *   Tool activity for a turn folded into one `_Tools: …_` line before its assistant reply.
 *   Proposed plans for a turn appended after that turn's last message.
 *   Tool activity and plans without a turn are appended after the transcript.
 */

export interface ThreadMarkdownInput {
  readonly title: string;
  readonly model: string | null;
  readonly branch: string | null;
  readonly messages: ReadonlyArray<
    Pick<OrchestrationMessage, "role" | "text" | "turnId" | "attachments" | "hidden">
  >;
  readonly activities: ReadonlyArray<
    Pick<OrchestrationThreadActivity, "tone" | "summary" | "turnId">
  >;
  readonly proposedPlans: ReadonlyArray<
    Pick<OrchestrationProposedPlan, "planMarkdown" | "turnId">
  >;
}

type ActivityLike = Pick<OrchestrationThreadActivity, "tone" | "summary">;

const TOOL_SUMMARY_SEPARATOR = " · ";
const ATTACHMENT_SEPARATOR = ", ";
const MAX_FILE_STEM_LENGTH = 80;

function pushToMap<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const existing = map.get(key);
  if (existing) {
    existing.push(value);
  } else {
    map.set(key, [value]);
  }
}

/** One-line summary of a turn's tool/error activity, or null when there is nothing to show. */
function summarizeToolActivity(activities: ReadonlyArray<ActivityLike>): string | null {
  const parts = activities.flatMap((activity) => {
    const summary = activity.summary.trim();
    if (summary.length === 0) return [];
    if (activity.tone === "tool") return [summary];
    if (activity.tone === "error") return [`error: ${summary}`];
    return [];
  });
  if (parts.length === 0) return null;
  return `_Tools: ${parts.join(TOOL_SUMMARY_SEPARATOR)}_`;
}

/** One-line list of attachment names, or null when the message has none. */
function summarizeAttachments(
  attachments: ReadonlyArray<{ readonly name: string }> | undefined,
): string | null {
  const names = (attachments ?? []).map((attachment) => attachment.name.trim()).filter(Boolean);
  if (names.length === 0) return null;
  return `_Attachments: ${names.join(ATTACHMENT_SEPARATOR)}_`;
}

function messageBody(message: {
  readonly text: string;
  readonly attachments?: ReadonlyArray<{ readonly name: string }> | undefined;
}): string {
  return [message.text, summarizeAttachments(message.attachments) ?? ""]
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .join("\n\n");
}

function section(heading: string, body: string): string {
  return `## ${heading}\n\n${body.trim()}`;
}

function planSection(planMarkdown: string): string {
  return `### Proposed plan\n\n${planMarkdown.trim()}`;
}

export function buildThreadMarkdown(input: ThreadMarkdownInput): string {
  // Hidden turns (e.g. Commander inbox prompts) are internal, so the timeline hides them. Their
  // messages and tool activity stay out of the transcript too.
  const hiddenTurnIds = new Set<string>();
  for (const message of input.messages) {
    if (message.hidden === true && message.turnId !== null) hiddenTurnIds.add(message.turnId);
  }
  // System messages and empty placeholders (e.g. streaming starts) are not transcript content.
  // Attachment-only messages (no text) still count as transcript content.
  const messages = input.messages.filter(
    (message) =>
      message.hidden !== true &&
      message.role !== "system" &&
      (message.text.trim().length > 0 || (message.attachments?.length ?? 0) > 0),
  );

  const toolsByTurn = new Map<string, ActivityLike[]>();
  const unattachedActivities: ActivityLike[] = [];
  for (const activity of input.activities) {
    if (activity.turnId !== null && hiddenTurnIds.has(activity.turnId)) continue;
    if (activity.turnId === null) {
      unattachedActivities.push(activity);
    } else {
      pushToMap(toolsByTurn, activity.turnId, activity);
    }
  }

  const plansByTurn = new Map<string, string[]>();
  const unattachedPlans: string[] = [];
  for (const plan of input.proposedPlans) {
    if (plan.planMarkdown.trim().length === 0) continue;
    if (plan.turnId === null) {
      unattachedPlans.push(plan.planMarkdown);
    } else {
      pushToMap(plansByTurn, plan.turnId, plan.planMarkdown);
    }
  }

  const lastIndexByTurn = new Map<string, number>();
  messages.forEach((message, index) => {
    if (message.turnId !== null) lastIndexByTurn.set(message.turnId, index);
  });

  const flushedTools = new Set<string>();
  const flushedPlans = new Set<string>();
  const blocks: string[] = [];

  const flushTools = (turnId: string) => {
    if (flushedTools.has(turnId)) return;
    flushedTools.add(turnId);
    const summary = summarizeToolActivity(toolsByTurn.get(turnId) ?? []);
    if (summary !== null) blocks.push(summary);
  };

  const flushPlans = (turnId: string) => {
    if (flushedPlans.has(turnId)) return;
    flushedPlans.add(turnId);
    for (const planMarkdown of plansByTurn.get(turnId) ?? []) {
      blocks.push(planSection(planMarkdown));
    }
  };

  messages.forEach((message, index) => {
    if (message.role === "user") {
      blocks.push(section("You", messageBody(message)));
    } else {
      if (message.turnId !== null) flushTools(message.turnId);
      blocks.push(section("Assistant", messageBody(message)));
    }

    if (message.turnId !== null && lastIndexByTurn.get(message.turnId) === index) {
      flushTools(message.turnId);
      flushPlans(message.turnId);
    }
  });

  // Turns that have tool activity or plans but no transcript message.
  for (const turnId of [...toolsByTurn.keys(), ...plansByTurn.keys()]) {
    flushTools(turnId);
    flushPlans(turnId);
  }
  // Errors such as failed setup scripts or checkpoint reverts carry no turn; keep them visible.
  const unattachedSummary = summarizeToolActivity(unattachedActivities);
  if (unattachedSummary !== null) blocks.push(unattachedSummary);
  for (const planMarkdown of unattachedPlans) {
    blocks.push(planSection(planMarkdown));
  }

  const header = [
    `# ${input.title.trim()}`,
    "",
    `- **Model:** ${input.model?.trim() || "unknown"}`,
    `- **Branch:** ${input.branch?.trim() || "none"}`,
  ].join("\n");

  return `${[header, ...blocks].join("\n\n")}\n`;
}

/** Filesystem-safe `<title>.md` name. Falls back to `thread.md` for empty titles. */
export function threadMarkdownFileName(title: string): string {
  const printable = Array.from(title, (char) => (char.charCodeAt(0) < 32 ? " " : char)).join("");
  const stem = printable
    .replace(/[\\/:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "")
    .slice(0, MAX_FILE_STEM_LENGTH)
    .trim();
  return `${stem.length > 0 ? stem : "thread"}.md`;
}
