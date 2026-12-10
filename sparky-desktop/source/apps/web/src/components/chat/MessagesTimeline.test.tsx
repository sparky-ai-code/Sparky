import { CheckpointRef, EnvironmentId, MessageId, TurnId } from "@sparky/contracts";
import { createRef, type ReactNode, type Ref } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import type { LegendListRef } from "@legendapp/list/react";

import {
  MessagesTimeline,
  deriveTimelineMinimapItems,
  resolveWorkEntryToolIconName,
} from "./MessagesTimeline";
import {
  resolveTimelineIsAtEnd,
  resolveTimelineMinimapHasPersistentGutter,
  resolveTimelineMinimapHeightStyle,
  resolveTimelineMinimapHitStripWidth,
  resolveTimelineMinimapIndexFromPointer,
  resolveTimelineMinimapInteractiveWidth,
  resolveTimelineMinimapTickOffsetPx,
  resolveTimelineMinimapTopPercent,
  resolveTimelineMinimapTrackHeightPx,
} from "./MessagesTimeline.logic";

vi.mock("@legendapp/list/react", async () => {
  const legendListTestId = "legend-list";

  const LegendList = (props: {
    data: Array<{ id: string }>;
    keyExtractor: (item: { id: string }) => string;
    renderItem: (args: { item: { id: string } }) => ReactNode;
    ListHeaderComponent?: ReactNode;
    ListFooterComponent?: ReactNode;
    anchoredEndSpace?: {
      anchorIndex: number;
      anchorMaxSize?: number;
      anchorOffset?: number;
      onReady?: (info: { anchorIndex: number }) => void;
      onSizeChanged?: (size: number) => void;
    };
    contentInsetEndAdjustment?: number;
    className?: string;
    maintainScrollAtEnd?:
      | boolean
      | {
          animated?: boolean;
          on?: {
            dataChange?: boolean;
            itemLayout?: boolean;
            layout?: boolean;
          };
        };
    maintainVisibleContentPosition?:
      | boolean
      | {
          data?: boolean;
          size?: boolean;
          shouldRestorePosition?: (item: { id: string }) => boolean;
        };
    ref?: Ref<LegendListRef>;
  }) => {
    if (props.anchoredEndSpace) {
      props.anchoredEndSpace.onSizeChanged?.(240);
      props.anchoredEndSpace.onReady?.({ anchorIndex: props.anchoredEndSpace.anchorIndex });
    }
    return (
      <div
        data-testid={legendListTestId}
        data-anchor-index={props.anchoredEndSpace?.anchorIndex}
        data-anchor-max-size={props.anchoredEndSpace?.anchorMaxSize}
        data-anchor-offset={props.anchoredEndSpace?.anchorOffset}
        data-anchor-on-ready={Boolean(props.anchoredEndSpace?.onReady)}
        data-content-inset-end={props.contentInsetEndAdjustment}
        data-class-name={props.className}
        data-maintain-scroll-at-end={props.maintainScrollAtEnd ? "enabled" : undefined}
        data-maintain-scroll-at-end-animated={
          typeof props.maintainScrollAtEnd === "object"
            ? props.maintainScrollAtEnd.animated
            : undefined
        }
        data-maintain-scroll-at-end-data-change={
          typeof props.maintainScrollAtEnd === "object"
            ? props.maintainScrollAtEnd.on?.dataChange
            : undefined
        }
        data-maintain-scroll-at-end-item-layout={
          typeof props.maintainScrollAtEnd === "object"
            ? props.maintainScrollAtEnd.on?.itemLayout
            : undefined
        }
        data-maintain-scroll-at-end-layout={
          typeof props.maintainScrollAtEnd === "object"
            ? props.maintainScrollAtEnd.on?.layout
            : undefined
        }
        data-maintain-visible-content-position={
          typeof props.maintainVisibleContentPosition === "object"
            ? "object"
            : props.maintainVisibleContentPosition
        }
        data-maintain-visible-content-position-data={
          typeof props.maintainVisibleContentPosition === "object"
            ? props.maintainVisibleContentPosition.data
            : undefined
        }
        data-maintain-visible-content-position-size={
          typeof props.maintainVisibleContentPosition === "object"
            ? props.maintainVisibleContentPosition.size
            : undefined
        }
      >
        {props.ListHeaderComponent}
        {props.data.map((item) => (
          <div key={props.keyExtractor(item)}>{props.renderItem({ item })}</div>
        ))}
        {props.ListFooterComponent}
      </div>
    );
  };

  return { LegendList };
});

function MockFileDiff(props: {
  fileDiff: { name?: string | null; prevName?: string | null };
  renderCustomHeader?: (fileDiff: {
    name?: string | null;
    prevName?: string | null;
  }) => React.ReactNode;
}) {
  return (
    <div data-testid="file-diff">
      {props.renderCustomHeader?.(props.fileDiff)}
      {props.fileDiff.name ?? props.fileDiff.prevName ?? "diff"}
    </div>
  );
}

vi.mock("@pierre/diffs/react", () => {
  return { FileDiff: MockFileDiff };
});

function matchMedia() {
  return {
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
}

beforeAll(() => {
  const classList = {
    add: () => {},
    remove: () => {},
    toggle: () => {},
    contains: () => false,
  };

  vi.stubGlobal("localStorage", {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
    clear: () => {},
  });
  vi.stubGlobal("window", {
    matchMedia,
    addEventListener: () => {},
    removeEventListener: () => {},
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      callback(0);
      return 0;
    },
    cancelAnimationFrame: () => {},
    desktopBridge: undefined,
  });
  vi.stubGlobal("document", {
    documentElement: {
      classList,
      offsetHeight: 0,
    },
  });
});

const ACTIVE_THREAD_ENVIRONMENT_ID = EnvironmentId.make("environment-local");
const MESSAGE_CREATED_AT = "2026-03-17T19:12:28.000Z";

function buildProps() {
  return {
    isWorking: false,
    activeTurnInProgress: false,
    activeTurnStartedAt: null,
    listRef: createRef<LegendListRef | null>(),
    latestTurn: null,
    runningTurnId: null,
    turnDiffSummaryByAssistantMessageId: new Map(),
    routeThreadKey: "environment-local:thread-1",
    onOpenTurnDiff: () => {},
    revertTurnCountByUserMessageId: new Map(),
    onRevertUserMessage: () => {},
    isRevertingCheckpoint: false,
    onImageExpand: () => {},
    activeThreadEnvironmentId: ACTIVE_THREAD_ENVIRONMENT_ID,
    markdownCwd: undefined,
    resolvedTheme: "light" as const,
    timestampFormat: "locale" as const,
    workspaceRoot: undefined,
    anchorMessageId: null,
    onAnchorReady: () => {},
    onAnchorSizeChanged: () => {},
    contentInsetEndAdjustment: 0,
    onIsAtEndChange: () => {},
    onManualNavigation: () => {},
  };
}

function buildLongUserMessageText(tail = "deep hidden detail only after expand") {
  return Array.from({ length: 9 }, (_, index) =>
    index === 8 ? tail : `Line ${index + 1}: ${"verbose prompt content ".repeat(8).trim()}`,
  ).join("\n");
}

function buildUserTimelineEntry(text: string) {
  return {
    id: "entry-1",
    kind: "message" as const,
    createdAt: MESSAGE_CREATED_AT,
    message: {
      id: MessageId.make("message-1"),
      role: "user" as const,
      text,
      turnId: null,
      createdAt: MESSAGE_CREATED_AT,
      updatedAt: MESSAGE_CREATED_AT,
      streaming: false,
    },
  };
}

describe("MessagesTimeline", () => {
  it.each([
    ["lift", "chat-streaming-tail-lift"],
    ["words", "chat-streaming-tail-word"],
  ] as const)("renders newly streamed words with the %s animation", (animation, className) => {
    const markup = renderToStaticMarkup(
      <MessagesTimeline
        {...buildProps()}
        streamingTextAnimation={animation}
        timelineEntries={[
          {
            id: "entry-streaming-assistant",
            kind: "message",
            createdAt: MESSAGE_CREATED_AT,
            message: {
              id: MessageId.make("message-streaming-assistant"),
              role: "assistant",
              text: "Fresh streamed words",
              turnId: TurnId.make("turn-streaming-assistant"),
              createdAt: MESSAGE_CREATED_AT,
              updatedAt: MESSAGE_CREATED_AT,
              streaming: true,
            },
          },
        ]}
      />,
    );

    expect(markup).toContain(className);
  });

  it("assigns distinct semantic icons to filesystem and search tools", () => {
    const tools = [
      { name: "ls", iconClass: "lucide-folder" },
      { name: "list_files", iconClass: "lucide-folder" },
      { name: "read", iconClass: "lucide-file" },
      { name: "grep", iconClass: "lucide-search" },
      { name: "find", iconClass: "lucide-folder-search" },
      { name: "write", iconClass: "lucide-file-plus-corner" },
      { name: "edit", iconClass: "lucide-file-pen-line" },
    ] as const;

    const iconNames = tools.map(({ name }) => resolveWorkEntryToolIconName(name));
    expect(iconNames).toEqual([
      "folder",
      "folder",
      "file",
      "search",
      "folder-search",
      "file-plus-2",
      "file-pen-line",
    ]);
    expect(new Set(iconNames).size).toBe(6);

    for (const { name, iconClass } of tools) {
      const markup = renderToStaticMarkup(
        <MessagesTimeline
          {...buildProps()}
          timelineEntries={[
            {
              id: `entry-${name}`,
              kind: "work",
              createdAt: MESSAGE_CREATED_AT,
              entry: {
                id: `work-${name}`,
                createdAt: MESSAGE_CREATED_AT,
                label: name,
                tone: "tool",
                toolName: name,
                itemType: name === "write" || name === "edit" ? "file_change" : "dynamic_tool_call",
              },
            },
          ]}
        />,
      );

      expect(markup).toContain(iconClass);
    }
  });

  it("renders Sparky thread tools with readable labels and icons", () => {
    const tools = [
      ["sparky_threads_list", "List threads", "messages-square"],
      ["sparky_project_branches", "List project branches", "folder-git"],
      ["sparky_thread_models", "List thread models", "sliders-horizontal"],
      ["sparky_thread_read", "Read thread", "eye"],
      ["sparky_thread_create", "Create thread", "file-plus-corner"],
      ["sparky_thread_message", "Message thread", "message-circle"],
      ["sparky_thread_steer", "Steer thread", "corner-down-right"],
    ] as const;

    for (const [name, label, icon] of tools) {
      const markup = renderToStaticMarkup(
        <MessagesTimeline
          {...buildProps()}
          timelineEntries={[
            {
              id: `entry-${name}`,
              kind: "work",
              createdAt: MESSAGE_CREATED_AT,
              entry: {
                id: `work-${name}`,
                createdAt: MESSAGE_CREATED_AT,
                label: name,
                tone: "tool",
                toolName: name,
                itemType: "dynamic_tool_call",
              },
            },
          ]}
        />,
      );

      expect(markup).toContain(`lucide-${icon}`);
      expect(markup).toContain(label);
      expect(markup).not.toContain(name);
    }
  });

  it("labels plugin calls with the provider integration and logo", () => {
    const markup = renderToStaticMarkup(
      <MessagesTimeline
        {...buildProps()}
        timelineEntries={[
          {
            id: "entry-gmail-plugin",
            kind: "work",
            createdAt: MESSAGE_CREATED_AT,
            entry: {
              id: "work-gmail-plugin",
              createdAt: MESSAGE_CREATED_AT,
              label: "Sparky plugin call",
              toolTitle: "Sparky plugin call",
              toolName: "sparky_plugin_call",
              toolData: { pluginId: "gmail" },
              tone: "tool",
              itemType: "mcp_tool_call",
            },
          },
        ]}
      />,
    );

    expect(markup).toContain("Use Gmail integration");
    expect(markup).toContain("plugin-logos/gmail.svg");
    expect(markup).not.toContain("Sparky plugin call");
  });

  it("labels runtime plugin calls when identity is nested in raw input", () => {
    const markup = renderToStaticMarkup(
      <MessagesTimeline
        {...buildProps()}
        timelineEntries={[
          {
            id: "entry-gmail-runtime-plugin",
            kind: "work",
            createdAt: MESSAGE_CREATED_AT,
            entry: {
              id: "work-gmail-runtime-plugin",
              createdAt: MESSAGE_CREATED_AT,
              label: "Sparky plugin call",
              toolTitle: "Sparky plugin call",
              toolName: "sparky_plugin_call",
              toolData: {
                kind: "sparky_plugin_call",
                rawInput: { pluginId: "gmail", action: "search_messages", input: {} },
              },
              tone: "tool",
              itemType: "dynamic_tool_call",
            },
          },
        ]}
      />,
    );

    expect(markup).toContain("Use Gmail integration");
    expect(markup).toContain("plugin-logos/gmail.svg");
    expect(markup).not.toContain("Sparky plugin call");
    expect(markup).not.toContain("lucide-hammer");
  });

  it("renders MCP tool calls with the MCP mark and readable tool names", () => {
    const markup = renderToStaticMarkup(
      <MessagesTimeline
        {...buildProps()}
        timelineEntries={[
          {
            id: "entry-sparky-mcp-call",
            kind: "work",
            createdAt: MESSAGE_CREATED_AT,
            entry: {
              id: "work-sparky-mcp-call",
              createdAt: MESSAGE_CREATED_AT,
              label: "sparky_mcp_call_tool",
              toolName: "sparky_mcp_call_tool",
              tone: "tool",
              itemType: "mcp_tool_call",
            },
          },
        ]}
      />,
    );

    expect(markup).toContain("lucide-send");
    expect(markup.toLowerCase()).toContain("run mcp tool");
    expect(markup).not.toContain("sparky_mcp_call_tool");
    expect(markup).not.toContain("lucide-hammer");
    expect(resolveWorkEntryToolIconName("sparky_mcp_setup_server")).toBe("plug-zap");
  });

  it("maps Claude Code tool names to specific icons and keeps the hammer for unknown tools", () => {
    const names = [
      "Bash",
      "Read",
      "Edit",
      "Write",
      "Grep",
      "Glob",
      "Task",
      "TodoWrite",
      "WebFetch",
      "WebSearch",
      "NotebookEdit",
    ];
    expect(names.map((name) => resolveWorkEntryToolIconName(name))).toEqual([
      "terminal",
      "file",
      "file-pen-line",
      "file-plus-2",
      "search",
      "folder-search",
      "split",
      "list-checks",
      "globe",
      "search-web",
      "file-pen-line",
    ]);
    expect(resolveWorkEntryToolIconName("SomeUnknownTool")).toBeUndefined();
  });

  it("maps thread archive and memory tools to restrained icons", () => {
    expect(resolveWorkEntryToolIconName("sparky_thread_archive")).toBe("archive");
    expect(resolveWorkEntryToolIconName("memory_add")).toBe("bookmark-plus");
    expect(resolveWorkEntryToolIconName("memory_update")).toBe("bookmark");
    expect(resolveWorkEntryToolIconName("memory_search")).toBe("search");
    expect(resolveWorkEntryToolIconName("memory_delete")).toBe("trash-2");
  });

  it("renders live file-change stats while the tool is running", () => {
    const markup = renderToStaticMarkup(
      <MessagesTimeline
        {...buildProps()}
        timelineEntries={[
          {
            id: "entry-edit-running",
            kind: "work",
            createdAt: MESSAGE_CREATED_AT,
            entry: {
              id: "work-edit-running",
              createdAt: MESSAGE_CREATED_AT,
              label: "Edit file",
              tone: "tool",
              toolName: "edit",
              itemType: "file_change",
              toolLifecycleStatus: "inProgress",
              diffStats: { additions: 7, deletions: 3 },
            },
          },
        ]}
      />,
    );

    expect(markup).toContain("Running");
    expect(markup).toContain("+7");
    expect(markup).toContain("-3");
  });

  it("places the running indicator directly after a plugin icon", () => {
    const markup = renderToStaticMarkup(
      <MessagesTimeline
        {...buildProps()}
        timelineEntries={[
          {
            id: "entry-gmail-running-order",
            kind: "work",
            createdAt: MESSAGE_CREATED_AT,
            entry: {
              id: "work-gmail-running-order",
              createdAt: MESSAGE_CREATED_AT,
              label: "Sparky plugin call",
              toolTitle: "Sparky plugin call",
              toolName: "sparky_plugin_call",
              toolData: { pluginId: "gmail" },
              tone: "tool",
              itemType: "mcp_tool_call",
              toolLifecycleStatus: "inProgress",
            },
          },
        ]}
      />,
    );

    expect(markup.indexOf("plugin-logos/gmail.svg")).toBeLessThan(
      markup.indexOf("lucide-loader-circle"),
    );
    expect(markup).toContain("Use Gmail integration");
  });

  it("keeps assistant changed-files headers sticky below the thread header", async () => {
    const assistantMessageId = MessageId.make("message-assistant-with-files");
    const turnId = TurnId.make("turn-with-files");
    const markup = renderToStaticMarkup(
      <MessagesTimeline
        {...buildProps()}
        timelineEntries={[
          {
            id: "entry-assistant-with-files",
            kind: "message",
            createdAt: MESSAGE_CREATED_AT,
            message: {
              id: assistantMessageId,
              role: "assistant",
              text: "Updated the fixture.",
              turnId,
              createdAt: MESSAGE_CREATED_AT,
              updatedAt: MESSAGE_CREATED_AT,
              streaming: false,
            },
          },
        ]}
        turnDiffSummaryByAssistantMessageId={
          new Map([
            [
              assistantMessageId,
              {
                turnId,
                checkpointTurnCount: 1,
                checkpointRef: CheckpointRef.make("checkpoint-with-files"),
                status: "ready",
                files: [{ path: "README.md", kind: "modified", additions: 2, deletions: 1 }],
                assistantMessageId,
                completedAt: MESSAGE_CREATED_AT,
              },
            ],
          ])
        }
      />,
    );

    expect(markup).toContain('class="sticky top-2 z-10');
    expect(markup).not.toContain("self-start");
    expect(markup).toContain("whitespace-nowrap");
    expect(markup).toContain("!size-[22px]");
    expect(markup).toContain("size-3");
    expect(markup).toContain('aria-label="View all 1 changed file in diff panel"');
    expect(markup).toContain("1 changed file");
  });

  it("derives minimap previews in one pass, keeping each turn's final assistant message", () => {
    const rows = [
      { kind: "message", id: "u1", message: { role: "user", text: " first  prompt " } },
      { kind: "message", id: "a1", message: { role: "assistant", text: "Intermediate" } },
      { kind: "work", id: "w1" },
      { kind: "message", id: "a2", message: { role: "assistant", text: "Final  answer" } },
      { kind: "message", id: "u2", message: { role: "user", text: "Second" } },
    ] as never;

    expect(deriveTimelineMinimapItems(rows)).toEqual([
      {
        id: "u1",
        rowIndex: 0,
        userText: "first prompt",
        assistantText: "Final answer",
      },
      { id: "u2", rowIndex: 4, userText: "Second", assistantText: null },
    ]);
  });

  it("uses LegendList isNearEnd when deciding whether the live edge is visible", async () => {
    expect(resolveTimelineIsAtEnd({ isNearEnd: true, isAtEnd: false })).toBe(true);
    expect(resolveTimelineIsAtEnd({ isNearEnd: false, isAtEnd: true })).toBe(false);
    expect(resolveTimelineIsAtEnd({ isAtEnd: true })).toBe(true);
    expect(resolveTimelineIsAtEnd(undefined)).toBeUndefined();

    expect(resolveTimelineMinimapHeightStyle(5)).toBe("min(32px, calc(100vh - 18rem))");
    // Long threads keep 8px per tick in the track; the visible rail is capped and scrolls.
    expect(resolveTimelineMinimapTrackHeightPx(200)).toBe(1592);
    expect(resolveTimelineMinimapHeightStyle(200)).toBe("min(1592px, calc(100vh - 18rem))");
    expect(resolveTimelineMinimapTickOffsetPx(2)).toBe(16);
    expect(resolveTimelineMinimapTopPercent(2, 5)).toBe(50);
    expect(
      resolveTimelineMinimapIndexFromPointer({
        itemCount: 101,
        railTop: 100,
        railHeight: 500,
        pointerY: 350,
      }),
    ).toBe(50);
    expect(
      resolveTimelineMinimapIndexFromPointer({
        itemCount: 101,
        railTop: 100,
        railHeight: 500,
        pointerY: 999,
      }),
    ).toBe(100);
    expect(resolveTimelineMinimapHasPersistentGutter(832)).toBe(false);
    expect(resolveTimelineMinimapHasPersistentGutter(863)).toBe(false);
    expect(resolveTimelineMinimapHasPersistentGutter(864)).toBe(true);

    // No usable gutter (zoomed in / narrow pane): the strip must go inert
    // instead of overlaying the centered content column.
    expect(resolveTimelineMinimapHitStripWidth(768)).toBe(0);
    expect(resolveTimelineMinimapHitStripWidth(792)).toBe(0);
    // Partial gutter: strip shrinks to what fits between the viewport edge
    // and the content column.
    expect(resolveTimelineMinimapHitStripWidth(820)).toBe(14);
    // Full gutter: unchanged 40px-wide strip.
    expect(resolveTimelineMinimapHitStripWidth(872)).toBe(40);
    expect(resolveTimelineMinimapHitStripWidth(1400)).toBe(40);
    expect(resolveTimelineMinimapHitStripWidth(0)).toBe(0);
    expect(resolveTimelineMinimapHitStripWidth(Number.NaN)).toBe(0);

    // The collapsed target stays narrow, but an open preview keeps its full
    // 20rem width plus the 2rem offset from the minimap rail interactive.
    expect(resolveTimelineMinimapInteractiveWidth(0, false)).toBe(0);
    expect(resolveTimelineMinimapInteractiveWidth(14, false)).toBe(14);
    expect(resolveTimelineMinimapInteractiveWidth(40, false)).toBe(40);
    expect(resolveTimelineMinimapInteractiveWidth(0, true)).toBe("22rem");
    expect(resolveTimelineMinimapInteractiveWidth(14, true)).toBe("22rem");
    expect(resolveTimelineMinimapInteractiveWidth(40, true)).toBe("22rem");
  });

  it("anchors a sent attachment message using its measured height", async () => {
    const onAnchorReady = vi.fn();
    const onAnchorSizeChanged = vi.fn();
    const firstEntry = buildUserTimelineEntry("First prompt.");
    const secondEntry = {
      ...buildUserTimelineEntry("Newest prompt."),
      id: "entry-2",
      message: {
        ...buildUserTimelineEntry("Newest prompt.").message,
        id: MessageId.make("message-2"),
        attachments: [
          {
            type: "image" as const,
            id: "attachment-1",
            name: "screenshot.png",
            mimeType: "image/png",
            sizeBytes: 1,
            previewUrl: "data:image/png;base64,iVBORw0KGgo=",
          },
        ],
      },
    };
    const markup = renderToStaticMarkup(
      <MessagesTimeline
        {...buildProps()}
        anchorMessageId={secondEntry.message.id}
        onAnchorReady={onAnchorReady}
        onAnchorSizeChanged={onAnchorSizeChanged}
        contentInsetEndAdjustment={144}
        timelineEntries={[firstEntry, secondEntry]}
      />,
    );

    expect(markup).toContain('data-anchor-index="1"');
    expect(markup).toContain('data-anchor-offset="16"');
    expect(markup).toContain('data-anchor-on-ready="true"');
    expect(markup).not.toContain("data-anchor-max-size=");
    expect(markup).toContain('data-content-inset-end="144"');
    expect(markup).toContain("[overflow-anchor:none]");
    expect(markup).not.toContain('data-maintain-scroll-at-end="enabled"');
    expect(markup).toContain('data-maintain-visible-content-position="object"');
    expect(markup).toContain('data-maintain-visible-content-position-data="true"');
    expect(markup).toContain('data-maintain-visible-content-position-size="false"');
    expect(onAnchorReady).toHaveBeenCalledOnce();
    expect(onAnchorReady).toHaveBeenCalledWith(secondEntry.message.id, 1);
    expect(onAnchorSizeChanged).toHaveBeenCalledWith(secondEntry.message.id, 240);
  });

  it("renders collapse controls for long user messages", async () => {
    const markup = renderToStaticMarkup(
      <MessagesTimeline
        {...buildProps()}
        timelineEntries={[buildUserTimelineEntry(buildLongUserMessageText())]}
      />,
    );

    expect(markup).toContain("Show full message");
    expect(markup).toContain('data-maintain-scroll-at-end="enabled"');
    expect(markup).toContain('data-maintain-scroll-at-end-animated="false"');
    expect(markup).toContain('data-maintain-scroll-at-end-data-change="true"');
    expect(markup).toContain('data-maintain-scroll-at-end-item-layout="true"');
    expect(markup).toContain('data-maintain-scroll-at-end-layout="true"');
    expect(markup).toContain('data-user-message-collapsed="true"');
    expect(markup).toContain('data-user-message-fade="true"');
    expect(markup).toContain('data-user-message-footer="true"');
  });

  it("disables automatic end-follow when thread auto-scroll is turned off", () => {
    const markup = renderToStaticMarkup(
      <MessagesTimeline
        {...buildProps()}
        autoScrollThreads={false}
        timelineEntries={[buildUserTimelineEntry("A message.")]}
      />,
    );

    expect(markup).not.toContain('data-maintain-scroll-at-end="enabled"');
  });

  it("does not render collapse controls for short user messages", async () => {
    const markup = renderToStaticMarkup(
      <MessagesTimeline
        {...buildProps()}
        timelineEntries={[buildUserTimelineEntry("Short prompt.")]}
      />,
    );

    expect(markup).not.toContain("Show full message");
    expect(markup).toContain('data-user-message-collapsible="false"');
  });

  it("renders inline terminal labels with the composer chip UI", async () => {
    const markup = renderToStaticMarkup(
      <MessagesTimeline
        {...buildProps()}
        timelineEntries={[
          buildUserTimelineEntry(
            [
              buildLongUserMessageText("yoo what's @terminal-1:1-5 mean"),
              "",
              "<terminal_context>",
              "- Terminal 1 lines 1-5:",
              "  1 | julius@mac effect-http-ws-cli % bun i",
              "  2 | bun install v1.3.9 (cf6cdbbb)",
              "</terminal_context>",
            ].join("\n"),
          ),
        ]}
      />,
    );

    expect(markup).toContain("Terminal 1 lines 1-5");
    expect(markup).toContain("lucide-terminal");
    expect(markup).toContain("yoo what&#x27;s</p>");
    expect(markup).toContain('<span aria-hidden="true"> </span>');
    expect(markup).toContain("Show full message");
  }, 20_000);

  it("renders chips for standalone element-pick context messages", async () => {
    const markup = renderToStaticMarkup(
      <MessagesTimeline
        {...buildProps()}
        timelineEntries={[
          buildUserTimelineEntry(
            [
              "<element_context>",
              "- <SubmitButton> (Button.tsx:12):",
              "  url: https://example.com/dashboard",
              "  selector: button.submit",
              "  source: /repo/src/Button.tsx:12:5",
              "  html:",
              '  <button class="submit">Save</button>',
              "</element_context>",
            ].join("\n"),
          ),
        ]}
      />,
    );

    expect(markup).toContain("SubmitButton");
    expect(markup).not.toContain("&lt;element_context");
    expect(markup).not.toContain("<element_context");
  });

  it("keeps the copy button for collapsed long user messages", async () => {
    const markup = renderToStaticMarkup(
      <MessagesTimeline
        {...buildProps()}
        timelineEntries={[buildUserTimelineEntry(buildLongUserMessageText())]}
      />,
    );

    expect(markup).toContain('aria-label="Copy link"');
    expect(markup).toContain('data-user-message-collapsed="true"');
    expect(markup).toContain('data-user-message-footer="true"');
  });

  it("renders context compaction entries in the normal work log", async () => {
    const markup = renderToStaticMarkup(
      <MessagesTimeline
        {...buildProps()}
        timelineEntries={[
          {
            id: "entry-1",
            kind: "work",
            createdAt: "2026-03-17T19:12:28.000Z",
            entry: {
              id: "work-1",
              createdAt: "2026-03-17T19:12:28.000Z",
              label: "Context compacted",
              tone: "info",
            },
          },
        ]}
      />,
    );

    expect(markup).toContain("Context compacted");
    expect(markup).toContain("Work Log");
  });

  it("formats changed file paths from the workspace root", async () => {
    const markup = renderToStaticMarkup(
      <MessagesTimeline
        {...buildProps()}
        timelineEntries={[
          {
            id: "entry-1",
            kind: "work",
            createdAt: "2026-03-17T19:12:28.000Z",
            entry: {
              id: "work-1",
              createdAt: "2026-03-17T19:12:28.000Z",
              label: "Updated files",
              tone: "tool",
              changedFiles: ["C:/Users/mike/dev-stuff/t3code/apps/web/src/session-logic.ts"],
            },
          },
        ]}
        workspaceRoot="C:/Users/mike/dev-stuff/t3code"
      />,
    );

    expect(markup).toContain("t3code/apps/web/src/session-logic.ts");
    expect(markup).not.toContain("C:/Users/mike/dev-stuff/t3code/apps/web/src/session-logic.ts");
  });

  it("renders review comment contexts as structured cards instead of raw tags", async () => {
    const markup = renderToStaticMarkup(
      <MessagesTimeline
        {...buildProps()}
        timelineEntries={[
          {
            id: "entry-1",
            kind: "message",
            createdAt: "2026-03-17T19:12:28.000Z",
            message: {
              id: MessageId.make("message-2"),
              role: "user",
              text: [
                '<review_comment sectionId="turn:2" sectionTitle="Turn 2" filePath="apps/web/src/lib/contextWindow.test.ts" startIndex="3" endIndex="14" rangeLabel="+47 to +58">',
                "Wadduo",
                "```diff",
                "@@ -0,0 +47,2 @@",
                '+  it("keeps valid zero-usage snapshots", () => {',
                "+    expect(snapshot).not.toBeNull();",
                "```",
                "</review_comment>",
              ].join("\n"),
              turnId: null,
              createdAt: "2026-03-17T19:12:28.000Z",
              updatedAt: "2026-03-17T19:12:28.000Z",
              streaming: false,
            },
          },
        ]}
      />,
    );

    expect(markup).toContain("contextWindow.test.ts");
    expect(markup).toContain("Wadduo");
    expect(markup).toContain('data-testid="file-diff"');
    expect(markup).not.toContain(">Review comment<");
    expect(markup).not.toContain("&lt;review_comment");
    expect(markup).not.toContain("&lt;/review_comment&gt;");
  });

  it("renders file review comments as source code instead of diffs", async () => {
    const markup = renderToStaticMarkup(
      <MessagesTimeline
        {...buildProps()}
        timelineEntries={[
          {
            id: "entry-1",
            kind: "message",
            createdAt: "2026-03-17T19:12:28.000Z",
            message: {
              id: MessageId.make("message-source-comment"),
              role: "user",
              text: [
                '<review_comment sectionId="file:docs/plan.md" sectionTitle="File comment" filePath="docs/plan.md" startIndex="0" endIndex="1" rangeLabel="L1 to L2">',
                "Clarify this.",
                "```md",
                "# Plan",
                "- Step one",
                "```",
                "</review_comment>",
              ].join("\n"),
              turnId: null,
              createdAt: "2026-03-17T19:12:28.000Z",
              updatedAt: "2026-03-17T19:12:28.000Z",
              streaming: false,
            },
          },
        ]}
      />,
    );

    expect(markup).toContain("plan.md");
    expect(markup).toContain("Clarify this.");
    expect(markup).toContain("# Plan");
    expect(markup).not.toContain('data-testid="file-diff"');
  });

  it("renders a unique custom icon for web search", () => {
    const markup = renderToStaticMarkup(
      <MessagesTimeline
        {...buildProps()}
        timelineEntries={[
          {
            id: "entry-web-search",
            kind: "work",
            createdAt: MESSAGE_CREATED_AT,
            entry: {
              id: "work-web-search",
              createdAt: MESSAGE_CREATED_AT,
              label: "Search the web",
              toolTitle: "Search the web",
              toolName: "web_search",
              itemType: "web_search",
              tone: "tool",
              toolLifecycleStatus: "completed",
            },
          },
        ]}
      />,
    );

    expect(markup).toContain('viewBox="0 0 24 24"');
    expect(markup).not.toContain("lucide-globe");
    expect(markup).not.toContain("Completed");
  });

  it("renders an empty favicon placeholder while web search is loading", () => {
    const markup = renderToStaticMarkup(
      <MessagesTimeline
        {...buildProps()}
        timelineEntries={[
          {
            id: "entry-web-search-loading",
            kind: "work",
            createdAt: MESSAGE_CREATED_AT,
            entry: {
              id: "work-web-search-loading",
              createdAt: MESSAGE_CREATED_AT,
              label: "Search the web",
              toolTitle: "Search the web",
              toolName: "web_search",
              itemType: "web_search",
              tone: "tool",
              toolLifecycleStatus: "inProgress",
            },
          },
        ]}
      />,
    );

    expect(markup).toContain('aria-label="Finding relevant sources"');
    expect(markup).toContain("bg-muted/45");
    expect(markup).not.toContain('viewBox="0 0 24 24"');
  });

  it("renders stacked source favicons and searched-web copy from structured results", () => {
    const markup = renderToStaticMarkup(
      <MessagesTimeline
        {...buildProps()}
        timelineEntries={[
          {
            id: "entry-web-search-sources",
            kind: "work",
            createdAt: MESSAGE_CREATED_AT,
            entry: {
              id: "work-web-search-sources",
              createdAt: MESSAGE_CREATED_AT,
              label: "Search the web",
              toolTitle: "Search the web",
              toolName: "web_search",
              itemType: "web_search",
              tone: "tool",
              detail: 'web_search({ query: "stale" })',
              toolLifecycleStatus: "completed",
              toolData: {
                result: {
                  output: JSON.stringify({
                    provider: "Exa",
                    results: [
                      {
                        title: "Docs",
                        snippet: "Useful docs",
                        url: "https://docs.example.com/a",
                        favicon_url: "https://cdn.example.com/docs-icon.png",
                      },
                      {
                        title: "Guide",
                        snippet: "Useful guide",
                        url: "https://guide.example.org/b",
                      },
                    ],
                  }),
                  isError: false,
                },
              },
            },
          },
        ]}
      />,
    );

    expect(markup).toContain("Found relevant sources");
    expect(markup).toContain("Sites searched: docs.example.com, guide.example.org");
    expect(markup).toContain('src="https://cdn.example.com/docs-icon.png"');
    expect(markup).toContain("-ml-1.5");
    expect(markup).not.toContain("stale");
    expect(markup).not.toContain("Tool call");
  });
  it("renders source favicons when a search result is already structured", () => {
    const markup = renderToStaticMarkup(
      <MessagesTimeline
        {...buildProps()}
        timelineEntries={[
          {
            id: "entry-web-search-direct-results",
            kind: "work",
            createdAt: MESSAGE_CREATED_AT,
            entry: {
              id: "work-web-search-direct-results",
              createdAt: MESSAGE_CREATED_AT,
              label: "Search the web",
              toolTitle: "Search the web",
              toolName: "web_search",
              itemType: "web_search",
              tone: "tool",
              toolLifecycleStatus: "completed",
              toolData: {
                provider: "Exa",
                results: [{ title: "Sparky", url: "https://sparky.llc/docs" }],
              },
            },
          },
        ]}
      />,
    );

    expect(markup).toContain("Sites searched: sparky.llc");
    expect(markup).toContain('src="https://sparky.llc/favicon.ico"');
    expect(markup).toContain("opacity-0");
  });

  it("renders a failure marker for failed tool lifecycle entries", async () => {
    const markup = renderToStaticMarkup(
      <MessagesTimeline
        {...buildProps()}
        timelineEntries={[
          {
            id: "entry-1",
            kind: "work",
            createdAt: "2026-03-17T19:12:28.000Z",
            entry: {
              id: "work-1",
              createdAt: "2026-03-17T19:12:28.000Z",
              label: "Glob",
              tone: "tool",
              toolLifecycleStatus: "failed",
              detail: "No files found",
            },
          },
        ]}
      />,
    );

    expect(markup).toContain("lucide-x");
    expect(markup).toContain('aria-label="Tool call failed"');
  });
});

describe("Sparky MCP and UI tool icons", () => {
  it("gives every MCP and UI customization tool its own icon", () => {
    const tools = [
      "sparky_mcp_setup_server",
      "sparky_mcp_remove_server",
      "sparky_mcp_list_tools",
      "sparky_mcp_call_tool",
      "sparky_ui_get",
      "sparky_ui_update",
      "sparky_ui_restore",
    ];
    const icons = tools.map((name) => resolveWorkEntryToolIconName(name));
    for (const icon of icons) expect(icon).toBeDefined();
    expect(new Set(icons).size).toBe(tools.length);
  });
});
