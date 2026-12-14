import type { CommanderIcon as CommanderIconValue } from "@sparky/contracts";
import { ArrowUpIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { isElectron } from "../../env";
import { cn } from "~/lib/utils";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "~/workspaceTitlebar";
import ChatMarkdown from "../ChatMarkdown";
import { CommanderIcon } from "../CommanderIcon";
import {
  buildChatBubbles,
  draftToSend,
  isAwaitingReply,
  TAPBACK_CHOICES,
  tapbackEmoji,
  type ChatBubble,
  type GroupChatEvent,
  type GroupTapback,
} from "./commanderGroupChat.logic";

/** Long-press time for touch, in milliseconds. Mouse uses double-click. */
export const TAPBACK_LONG_PRESS_MS = 500;

/** A group member: a Commander with the icon and title the sidebar already shows. */
export interface CommanderGroupMember {
  readonly threadId: string;
  readonly title: string;
  readonly icon: CommanderIconValue;
}

/**
 * Commander group chat: messages, short acknowledgments and replies only.
 * Tool activity never reaches the group, so the view shows none.
 */
export function CommanderGroupChatView(props: {
  readonly title: string;
  /** Member Commanders shown in the header, in group order. */
  readonly members: readonly CommanderGroupMember[];
  readonly events: readonly GroupChatEvent[];
  /** Null until the server can take a message. The input stays disabled then. Resolves false if it was not stored. */
  readonly onSend: ((text: string) => Promise<boolean>) | null;
  /** Re-checks the typing state, so it can time out while the view is open. */
  readonly now?: () => number;
}) {
  const { title, members, events, onSend, now = Date.now } = props;
  const [draft, setDraft] = useState("");
  const [pickerFor, setPickerFor] = useState<string | null>(null);
  // Tapbacks the user adds here. They are not sent to the server: there is no user tapback RPC yet.
  const [localTapbacks, setLocalTapbacks] = useState<ReadonlyMap<string, readonly string[]>>(() => new Map());
  const logRef = useRef<HTMLDivElement>(null);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const bubbles = useMemo(() => buildChatBubbles(events), [events]);
  const awaiting = isAwaitingReply(events, now());

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [bubbles.length, awaiting]);

  useEffect(() => {
    if (pickerFor === null) return;
    // Tapping anywhere but the picker closes it. Picker taps must reach their click.
    const close = (event: globalThis.PointerEvent) => {
      if (event.target instanceof Element && event.target.closest("[data-tapback-picker]")) return;
      setPickerFor(null);
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [pickerFor]);

  const send = () => {
    const text = draftToSend(draft);
    if (text === null || onSend === null) return;
    setDraft("");
    // Put the text back if the server did not store it, unless the user has typed again.
    void onSend(text).then((stored) => {
      if (!stored) setDraft((current) => (current === "" ? text : current));
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send();
    }
  };

  const cancelPress = () => {
    if (pressTimer.current !== null) clearTimeout(pressTimer.current);
    pressTimer.current = null;
  };

  const startPress = (event: PointerEvent<HTMLDivElement>, id: string) => {
    if (event.pointerType === "mouse") return; // desktop uses double-click
    cancelPress();
    pressTimer.current = setTimeout(() => setPickerFor(id), TAPBACK_LONG_PRESS_MS);
  };

  const pickTapback = (messageId: string, emoji: string) => {
    setLocalTapbacks((prev) => {
      const next = new Map(prev);
      const current = next.get(messageId) ?? [];
      next.set(messageId, current.includes(emoji) ? current : [...current, emoji]);
      return next;
    });
    setPickerFor(null);
  };

  return (
    <section
      className="flex min-h-0 min-w-0 flex-1 flex-col bg-background"
      aria-label={`${title} group chat`}
    >
      <header
        className={cn(
          "workspace-topbar flex min-w-0 items-center gap-3 border-b border-border px-3 sm:px-5",
          isElectron ? "drag-region" : null,
          COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
        )}
      >
        <h2
          className="min-w-0 max-w-[40%] shrink-0 truncate text-sm font-medium text-foreground"
          title={title}
        >
          {title}
        </h2>
        {members.length > 0 ? (
          <ul aria-label="Members" className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
            {members.map((member) => (
              <li
                key={member.threadId}
                className="inline-flex max-w-[180px] shrink-0 items-center gap-1.5 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground"
              >
                <CommanderIcon icon={member.icon} className="size-3.5 shrink-0" />
                <span className="truncate">{member.title}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </header>

      <div
        ref={logRef}
        role="log"
        aria-live="polite"
        className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain px-4 pt-4 pb-2 sm:px-6"
      >
        {bubbles.map((bubble, index) => {
          const previous = bubbles[index - 1];
          const gap = previous !== undefined && previous.outgoing !== bubble.outgoing;
          return (
            <BubbleRow
              key={bubble.id}
              bubble={bubble}
              gap={gap}
              picking={pickerFor === bubble.id}
              extraReactions={localTapbacks.get(bubble.id) ?? []}
              onOpenPicker={() => setPickerFor(bubble.id)}
              onPressStart={(event) => startPress(event, bubble.id)}
              onPressEnd={cancelPress}
              onPick={(emoji) => pickTapback(bubble.id, emoji)}
            />
          );
        })}
        {awaiting ? <TypingIndicator /> : null}
      </div>

      <div className="flex items-end gap-2 bg-background px-4 pt-2 pb-[calc(14px+env(safe-area-inset-bottom))] sm:px-6">
        <div className="chat-composer-glass flex min-h-9 flex-1 items-end rounded-[20px] border border-border px-3 transition-[border-color] duration-200 focus-within:border-foreground/15">
          <textarea
            aria-label="Message"
            placeholder="Message the group..."
            rows={1}
            value={draft}
            disabled={onSend === null}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            className="max-h-30 flex-1 resize-none bg-transparent py-2 text-sm leading-5 text-foreground outline-none placeholder:text-muted-foreground/70"
          />
        </div>
        <button
          type="button"
          aria-label="Send"
          disabled={onSend === null || draft.trim().length === 0}
          onMouseDown={(event) => event.preventDefault()}
          onClick={send}
          className="mb-px flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/90 text-primary-foreground transition-opacity disabled:opacity-30"
        >
          <ArrowUpIcon className="size-4" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}

function BubbleRow(props: {
  readonly bubble: ChatBubble;
  readonly gap: boolean;
  readonly picking: boolean;
  readonly extraReactions: readonly string[];
  readonly onOpenPicker: () => void;
  readonly onPressStart: (event: PointerEvent<HTMLDivElement>) => void;
  readonly onPressEnd: () => void;
  readonly onPick: (emoji: string) => void;
}) {
  const { bubble, gap, picking, extraReactions, onOpenPicker, onPressStart, onPressEnd, onPick } = props;
  const reactions = [...new Set([...bubble.reactions, ...extraReactions])];
  const side = bubble.outgoing ? "items-end" : "items-start";

  return (
    <div className={`flex min-w-0 flex-col ${side} ${gap ? "mt-2.5" : ""} ${reactions.length ? "mb-3" : ""}`}>
      <div
        className="relative min-w-0 max-w-[80%]"
        onDoubleClick={onOpenPicker}
        onPointerDown={onPressStart}
        onPointerUp={onPressEnd}
        onPointerLeave={onPressEnd}
        onPointerCancel={onPressEnd}
      >
        {bubble.jumbo ? (
          <div className="px-1 py-0.5 text-[44px] leading-tight">{bubble.text}</div>
        ) : bubble.outgoing ? (
          // Same surface as a user message in the thread view.
          <div className="min-w-0 rounded-2xl border border-border bg-secondary px-3.5 py-3 shadow-(--surface-highlight) [overflow-wrap:anywhere]">
            <ChatMarkdown text={bubble.text} cwd={undefined} lineBreaks />
          </div>
        ) : (
          // Same plain surface as an assistant message in the thread view.
          <div className="min-w-0 px-1 py-0.5 [overflow-wrap:anywhere]">
            <ChatMarkdown text={bubble.text} cwd={undefined} />
          </div>
        )}
        {reactions.length > 0 ? (
          <span
            className={`absolute -bottom-3 ${bubble.outgoing ? "-right-2" : "-left-2"} rounded-full border-2 border-background bg-muted px-1.5 py-0.5 text-sm leading-tight shadow-sm`}
            data-testid="tapback-badge"
          >
            {reactions.join(" ")}
          </span>
        ) : null}
      </div>
      {picking ? (
        <div
          role="group"
          aria-label="Tapback"
          data-tapback-picker=""
          className={`mt-1.5 flex max-w-full flex-wrap gap-0.5 rounded-full bg-muted p-1 shadow-lg ${bubble.outgoing ? "self-end" : "self-start"}`}
        >
          {TAPBACK_CHOICES.map((tapback: GroupTapback) => {
            const emoji = tapbackEmoji(tapback);
            return (
              <button
                key={tapback}
                type="button"
                aria-label={`React ${emoji}`}
                onClick={(event) => {
                  event.stopPropagation();
                  onPick(emoji);
                }}
                className="flex size-9 items-center justify-center rounded-full text-xl hover:bg-accent"
              >
                {emoji}
              </button>
            );
          })}
        </div>
      ) : null}
      {bubble.receipt ? <div className="mt-0.5 px-1 text-[11px] text-muted-foreground">Delivered</div> : null}
    </div>
  );
}

function TypingIndicator() {
  return (
    <div className="mt-2.5 flex items-start">
      <div className="inline-flex gap-1 rounded-2xl border border-border bg-secondary px-3.5 py-3" aria-label="Typing" role="status">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="size-1.5 animate-pulse rounded-full bg-muted-foreground"
            style={{ animationDelay: `${i * 0.2}s` }}
          />
        ))}
      </div>
    </div>
  );
}
