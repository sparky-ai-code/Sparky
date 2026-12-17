import type { MessagesTimelineRow } from "./MessagesTimeline.logic";

export interface TimelineMinimapItem {
  readonly id: string;
  readonly rowIndex: number;
  readonly userText: string | null;
  readonly assistantText: string | null;
}

type MinimapMessage = Extract<MessagesTimelineRow, { kind: "message" }>["message"];

function normalizeMessagePreview(message: MinimapMessage) {
  const compact = message.text?.replace(/\s+/g, " ").trim() ?? "";
  return compact.length > 0 ? compact : null;
}

export function deriveTimelineMinimapItems(
  rows: ReadonlyArray<MessagesTimelineRow>,
  previewForMessage: (message: MinimapMessage) => string | null = normalizeMessagePreview,
): TimelineMinimapItem[] {
  const items: TimelineMinimapItem[] = [];
  let currentItem: TimelineMinimapItem | null = null;
  let assistantMessage: MinimapMessage | null = null;

  const pushCurrentItem = () => {
    if (currentItem) {
      items.push({
        ...currentItem,
        assistantText: assistantMessage ? previewForMessage(assistantMessage) : null,
      });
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
        userText: previewForMessage(row.message),
        assistantText: null,
      };
      assistantMessage = null;
    } else if (row.message.role === "assistant" && currentItem) {
      assistantMessage = row.message;
    }
  }

  pushCurrentItem();
  return items;
}

/**
 * One cache per mounted minimap. Timeline row arrays change during streaming
 * but keep their historical message objects, so only changed text normalizes
 * again. Weak keys don't retain messages after history is released.
 */
export function createTimelineMinimapItemDeriver() {
  const cache = new WeakMap<
    MinimapMessage,
    { text: MinimapMessage["text"]; preview: string | null }
  >();
  const previewForMessage = (message: MinimapMessage) => {
    const previous = cache.get(message);
    if (previous !== undefined && previous.text === message.text) return previous.preview;
    const preview = normalizeMessagePreview(message);
    cache.set(message, { text: message.text, preview });
    return preview;
  };
  return (rows: ReadonlyArray<MessagesTimelineRow>) =>
    deriveTimelineMinimapItems(rows, previewForMessage);
}
