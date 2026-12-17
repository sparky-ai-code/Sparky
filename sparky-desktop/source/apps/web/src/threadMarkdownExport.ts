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
  readonly proposedPlans: ReadonlyArray<Pick<OrchestrationProposedPlan, "planMarkdown" | "turnId">>;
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
  const parts: string[] = [];
  for (const activity of activities) {
    if (activity.tone !== "tool" && activity.tone !== "error") continue;
    const summary = activity.summary.trim();
    if (!summary) continue;
    parts.push(activity.tone === "error" ? `error: ${summary}` : summary);
  }
  if (parts.length === 0) return null;
  return `_Tools: ${parts.join(TOOL_SUMMARY_SEPARATOR)}_`;
}

function messageBody(
  text: string,
  attachments: ReadonlyArray<{ readonly name: string }> | undefined,
): string {
  if (!attachments?.length) return text;
  const names: string[] = [];
  for (const attachment of attachments) {
    const trimmed = attachment.name.trim();
    if (trimmed) names.push(trimmed);
  }
  if (names.length === 0) return text;
  const summary = `_Attachments: ${names.join(ATTACHMENT_SEPARATOR)}_`;
  return text ? `${text}\n\n${summary}` : summary;
}

function section(heading: string, body: string): string {
  return `## ${heading}\n\n${body}`;
}

function planSection(planMarkdown: string): string {
  return `### Proposed plan\n\n${planMarkdown}`;
}

export function buildThreadMarkdown(input: ThreadMarkdownInput): string {
  // Hidden turns (e.g. Commander inbox prompts) are internal, so the timeline hides them. Their
  // messages and tool activity stay out of the transcript too.
  const hiddenTurnIds = new Set<string>();
  const lastIndexByTurn = new Map<string, number>();
  const messages: ThreadMarkdownInput["messages"][number][] = [];
  const texts: string[] = [];
  for (const message of input.messages) {
    if (message.hidden === true) {
      if (message.turnId !== null) hiddenTurnIds.add(message.turnId);
      continue;
    }
    // Attachment-only messages (no text) still count as transcript content.
    if (message.role === "system") continue;
    const text = message.text.trim();
    if (!text && !message.attachments?.length) continue;
    if (message.turnId !== null) lastIndexByTurn.set(message.turnId, messages.length);
    messages.push(message);
    texts.push(text);
  }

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
    const markdown = plan.planMarkdown.trim();
    if (!markdown) continue;
    if (plan.turnId === null) {
      unattachedPlans.push(markdown);
    } else {
      pushToMap(plansByTurn, plan.turnId, markdown);
    }
  }

  const header = [
    `# ${input.title.trim()}`,
    "",
    `- **Model:** ${input.model?.trim() || "unknown"}`,
    `- **Branch:** ${input.branch?.trim() || "none"}`,
  ].join("\n");
  const blocks = [header];

  const flushTools = (turnId: string) => {
    const activities = toolsByTurn.get(turnId);
    if (!activities) return;
    toolsByTurn.delete(turnId);
    const summary = summarizeToolActivity(activities);
    if (summary !== null) blocks.push(summary);
  };

  const flushPlans = (turnId: string) => {
    const plans = plansByTurn.get(turnId);
    if (!plans) return;
    plansByTurn.delete(turnId);
    for (const planMarkdown of plans) blocks.push(planSection(planMarkdown));
  };

  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index]!;
    if (message.role !== "user" && message.turnId !== null) flushTools(message.turnId);
    blocks.push(
      section(
        message.role === "user" ? "You" : "Assistant",
        messageBody(texts[index]!, message.attachments),
      ),
    );
    if (message.turnId !== null && lastIndexByTurn.get(message.turnId) === index) {
      flushTools(message.turnId);
      flushPlans(message.turnId);
    }
  }

  // Tool keys still determine the order of orphan turns, even if the activity
  // itself is not printable. Deleting each current key does not reorder others.
  for (const turnId of toolsByTurn.keys()) {
    flushTools(turnId);
    flushPlans(turnId);
  }
  for (const turnId of plansByTurn.keys()) flushPlans(turnId);
  // Errors such as failed setup scripts or checkpoint reverts carry no turn; keep them visible.
  const unattachedSummary = summarizeToolActivity(unattachedActivities);
  if (unattachedSummary !== null) blocks.push(unattachedSummary);
  for (const planMarkdown of unattachedPlans) {
    blocks.push(planSection(planMarkdown));
  }

  return `${blocks.join("\n\n")}\n`;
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
