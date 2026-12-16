import {
  type KeybindingCommand,
  type FilesystemBrowseEntry,
  type ThreadSearchMessageHit,
} from "@sparky/contracts";
import type { SidebarThreadSortOrder } from "@sparky/contracts/settings";
import { type ReactNode } from "react";
import { sortThreads } from "../lib/threadSort";
import { formatRelativeTimeLabel } from "../timestampFormat";
import { type Project, type SidebarThreadSummary, type Thread } from "../types";

export const RECENT_THREAD_LIMIT = 12;
export const MESSAGE_SEARCH_GROUP_VALUE = "messages-search";
export const MESSAGE_SEARCH_MIN_QUERY_LENGTH = 3;
export const MESSAGE_SEARCH_DEBOUNCE_MS = 200;
export const MESSAGE_SEARCH_LIMIT = 20;
export const ITEM_ICON_CLASS = "size-4 text-muted-foreground/80";
export const ADDON_ICON_CLASS = "size-4";

export interface CommandPaletteItem {
  readonly kind: "action" | "submenu";
  readonly value: string;
  readonly searchTerms: ReadonlyArray<string>;
  readonly title: ReactNode;
  readonly description?: string;
  readonly timestamp?: string;
  readonly icon: ReactNode;
  readonly disabled?: boolean;
  /** Optional content rendered inline before the title text. */
  readonly titleLeadingContent?: ReactNode;
  /** Optional content rendered inline after the title text (before the timestamp). */
  readonly titleTrailingContent?: ReactNode;
  readonly shortcutCommand?: KeybindingCommand;
}

export interface CommandPaletteActionItem extends CommandPaletteItem {
  readonly kind: "action";
  readonly keepOpen?: boolean;
  readonly run: () => Promise<void>;
}

export interface CommandPaletteSubmenuItem extends CommandPaletteItem {
  readonly kind: "submenu";
  readonly addonIcon: ReactNode;
  readonly groups: ReadonlyArray<CommandPaletteGroup>;
  readonly initialQuery?: string;
}

export interface CommandPaletteGroup {
  readonly value: string;
  readonly label: string;
  readonly items: ReadonlyArray<CommandPaletteActionItem | CommandPaletteSubmenuItem>;
}

export interface CommandPaletteView {
  readonly addonIcon: ReactNode;
  readonly groups: ReadonlyArray<CommandPaletteGroup>;
  readonly initialQuery?: string;
}

export type CommandPaletteMode = "root" | "root-browse" | "submenu" | "submenu-browse";

export function filterBrowseEntries(input: {
  browseEntries: ReadonlyArray<FilesystemBrowseEntry>;
  browseFilterQuery: string;
  highlightedItemValue: string | null;
}): {
  filteredEntries: FilesystemBrowseEntry[];
  highlightedEntry: FilesystemBrowseEntry | null;
  exactEntry: FilesystemBrowseEntry | null;
} {
  const lowerFilter = input.browseFilterQuery.toLowerCase();
  const showHidden = input.browseFilterQuery.startsWith(".");

  const filteredEntries = input.browseEntries.filter(
    (entry) =>
      entry.name.toLowerCase().startsWith(lowerFilter) &&
      (showHidden || !entry.name.startsWith(".")),
  );

  let highlightedEntry: FilesystemBrowseEntry | null = null;
  if (input.highlightedItemValue?.startsWith("browse:")) {
    const highlightedPath = input.highlightedItemValue.slice("browse:".length);
    highlightedEntry = filteredEntries.find((entry) => entry.fullPath === highlightedPath) ?? null;
  }

  const exactEntry =
    input.browseFilterQuery.length > 0
      ? (filteredEntries.find((entry) => entry.name === input.browseFilterQuery) ?? null)
      : null;

  return { filteredEntries, highlightedEntry, exactEntry };
}

export function normalizeSearchText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

export function buildProjectActionItems(input: {
  projects: ReadonlyArray<Project>;
  valuePrefix: string;
  icon: (project: Project) => ReactNode;
  runProject: (project: Project) => Promise<void>;
  shortcutCommand?: KeybindingCommand;
}): CommandPaletteActionItem[] {
  return input.projects.map((project) => ({
    kind: "action",
    value: `${input.valuePrefix}:${project.environmentId}:${project.id}`,
    searchTerms: [project.title, project.workspaceRoot],
    title: project.title,
    description: project.workspaceRoot,
    icon: input.icon(project),
    ...(input.shortcutCommand !== undefined ? { shortcutCommand: input.shortcutCommand } : {}),
    run: async () => {
      await input.runProject(project);
    },
  }));
}

export type BuildThreadActionItemsThread = Pick<
  SidebarThreadSummary,
  "archivedAt" | "branch" | "createdAt" | "environmentId" | "id" | "projectId" | "title"
> & {
  updatedAt: string;
  latestUserMessageAt?: string | null;
};

export function buildThreadActionItems<TThread extends BuildThreadActionItemsThread>(input: {
  threads: ReadonlyArray<TThread>;
  activeThreadId?: Thread["id"];
  projectTitleById: ReadonlyMap<Project["id"], string>;
  sortOrder: SidebarThreadSortOrder;
  icon: ReactNode;
  /** Optional content rendered inline before the title text per-thread. */
  renderLeadingContent?: (thread: TThread) => ReactNode;
  /** Optional content rendered inline after the title text per-thread. */
  renderTrailingContent?: (thread: TThread) => ReactNode;
  runThread: (thread: Pick<SidebarThreadSummary, "environmentId" | "id">) => Promise<void>;
  limit?: number;
}): CommandPaletteActionItem[] {
  const sortedThreads = sortThreads(
    input.threads.filter((thread) => thread.archivedAt === null),
    input.sortOrder,
  );
  const visibleThreads =
    input.limit === undefined ? sortedThreads : sortedThreads.slice(0, input.limit);

  return visibleThreads.map((thread) => {
    const projectTitle = input.projectTitleById.get(thread.projectId);
    const descriptionParts: string[] = [];

    if (projectTitle) {
      descriptionParts.push(projectTitle);
    }
    if (thread.branch) {
      descriptionParts.push(`#${thread.branch}`);
    }
    if (thread.id === input.activeThreadId) {
      descriptionParts.push("Current thread");
    }

    const leadingContent = input.renderLeadingContent?.(thread);
    const trailingContent = input.renderTrailingContent?.(thread);

    return Object.assign(
      {
        kind: "action" as const,
        value: `thread:${thread.id}`,
        searchTerms: [thread.title, projectTitle ?? ``, thread.branch ?? ``],
        title: thread.title,
        description: descriptionParts.join(` · `),
        timestamp: formatRelativeTimeLabel(
          thread.latestUserMessageAt ?? thread.updatedAt ?? thread.createdAt,
        ),
        icon: input.icon,
      },
      leadingContent ? { titleLeadingContent: leadingContent } : {},
      trailingContent ? { titleTrailingContent: trailingContent } : {},
      {
        run: async () => {
          await input.runThread(thread);
        },
      },
    );
  });
}

type PaletteSearchItem = CommandPaletteGroup["items"][number];

interface GroupSearchText {
  readonly joined: string[];
  readonly fields: Array<ReadonlyArray<string> | undefined>;
}

// Thread/project item arrays are rebuilt when their underlying data changes,
// not on keystrokes. Start retaining normalized text only for groups that
// are searched more than once, and let it go when the item array is dropped.
const groupSearchTextByItems = new WeakMap<
  ReadonlyArray<PaletteSearchItem>,
  GroupSearchText | null
>();

function rankCommandPaletteItemMatch(
  terms: ReadonlyArray<string>,
  query: string,
  normalized: boolean,
): number {
  let index = 0;
  for (const term of terms) {
    // Drop raw empty terms, but not whitespace-only terms that normalized to
    // empty. They still occupy their original ranking position.
    if (!normalized && term.length === 0) continue;
    const field = normalized ? term : normalizeSearchText(term);
    if (field === query) return 1_003 - index * 100;
    if (field.startsWith(query)) return 1_002 - index * 100;
    if (field.includes(query)) return 1_001 - index * 100;
    index += 1;
  }

  // A joined match may span two fields, even though neither one ranks alone.
  return 0;
}

export function filterCommandPaletteGroups(input: {
  activeGroups: ReadonlyArray<CommandPaletteGroup>;
  query: string;
  isInSubmenu: boolean;
  projectSearchItems: ReadonlyArray<CommandPaletteActionItem>;
  threadSearchItems: ReadonlyArray<CommandPaletteActionItem>;
  /** Server-matched message hits; already filtered by the search RPC, so shown unfiltered. */
  messageSearchItems?: ReadonlyArray<CommandPaletteActionItem>;
}): CommandPaletteGroup[] {
  const isActionsFilter = input.query.startsWith(">");
  const searchQuery = isActionsFilter ? input.query.slice(1) : input.query;
  const normalizedQuery = normalizeSearchText(searchQuery);

  if (normalizedQuery.length === 0) {
    if (isActionsFilter) {
      return input.activeGroups.filter((group) => group.value === "actions");
    }
    return [...input.activeGroups];
  }

  let baseGroups = [...input.activeGroups];
  if (isActionsFilter) {
    baseGroups = baseGroups.filter((group) => group.value === "actions");
  } else if (!input.isInSubmenu) {
    baseGroups = baseGroups.filter((group) => group.value !== "recent-threads");
  }

  const searchableGroups = [...baseGroups];
  if (!input.isInSubmenu && !isActionsFilter) {
    if (input.projectSearchItems.length > 0) {
      searchableGroups.push({
        value: "projects-search",
        label: "Projects",
        items: input.projectSearchItems,
      });
    }
    if (input.threadSearchItems.length > 0) {
      searchableGroups.push({
        value: "threads-search",
        label: "Threads",
        items: input.threadSearchItems,
      });
    }
    if (input.messageSearchItems && input.messageSearchItems.length > 0) {
      searchableGroups.push({
        value: MESSAGE_SEARCH_GROUP_VALUE,
        label: "Messages",
        items: input.messageSearchItems,
      });
    }
  }

  return searchableGroups.flatMap((group) => {
    if (group.value === MESSAGE_SEARCH_GROUP_VALUE) {
      return group.items.length > 0 ? [group] : [];
    }
    const cachedSearchText = groupSearchTextByItems.get(group.items);
    const newSearchText: GroupSearchText | undefined =
      cachedSearchText === null ? { joined: [], fields: [] } : undefined;
    const searchText = cachedSearchText ?? newSearchText;
    const ranked: { item: PaletteSearchItem; rank: number }[] = [];
    for (let index = 0; index < group.items.length; index += 1) {
      const item = group.items[index]!;
      const joined =
        cachedSearchText?.joined[index] ?? normalizeSearchText(item.searchTerms.join(" "));
      newSearchText?.joined.push(joined);
      if (!joined.includes(normalizedQuery)) continue;
      const fields = searchText
        ? (searchText.fields[index] ??= item.searchTerms
            .filter((term) => term.length > 0)
            .map(normalizeSearchText))
        : undefined;
      ranked.push({
        item,
        rank: rankCommandPaletteItemMatch(
          fields ?? item.searchTerms,
          normalizedQuery,
          fields !== undefined,
        ),
      });
    }
    if (!cachedSearchText) groupSearchTextByItems.set(group.items, searchText ?? null);

    // Array.sort is stable, so equal ranks retain the original order.
    const items = ranked.sort((left, right) => right.rank - left.rank).map((entry) => entry.item);

    if (items.length === 0) {
      return [];
    }

    return [{ value: group.value, label: group.label, items }];
  });
}

/**
 * Returns the query to search messages for, or "" when the palette should not
 * run a message search (too short, actions-only mode, or a non-root view).
 */
export function getMessageSearchQuery(input: { query: string; mode: CommandPaletteMode }): string {
  if (input.mode !== "root" || input.query.startsWith(">")) {
    return "";
  }
  const trimmed = input.query.trim();
  return trimmed.length >= MESSAGE_SEARCH_MIN_QUERY_LENGTH ? trimmed : "";
}

export function buildMessageSearchActionItems<Hit extends ThreadSearchMessageHit>(input: {
  hits: ReadonlyArray<Hit>;
  query: string;
  threadTitleById: ReadonlyMap<string, string>;
  icon: ReactNode;
  renderSnippet: (snippet: string, query: string) => ReactNode;
  runMessage: (hit: Hit) => Promise<void>;
}): CommandPaletteActionItem[] {
  return input.hits.map((hit) => {
    const threadTitle = input.threadTitleById.get(hit.threadId) ?? "Untitled thread";
    return {
      kind: "action",
      value: `message:${hit.threadId}:${hit.messageId}`,
      searchTerms: [hit.snippet, threadTitle],
      title: input.renderSnippet(hit.snippet, input.query),
      description: threadTitle,
      timestamp: formatRelativeTimeLabel(hit.createdAt),
      icon: input.icon,
      run: async () => {
        await input.runMessage(hit);
      },
    };
  });
}

export interface SnippetSegment {
  readonly text: string;
  readonly highlighted: boolean;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Splits a snippet into plain and matched segments (case-insensitive, for highlighting).
 *
 * Matches come from a Unicode-aware RegExp over the original snippet, so each
 * index and length refers to the text being sliced. Lowercasing first can
 * change string length (for example "İ"), which would shift the highlight.
 */
export function splitSnippetByQuery(snippet: string, query: string): SnippetSegment[] {
  const needle = query.trim();
  if (needle.length === 0) {
    return [{ text: snippet, highlighted: false }];
  }

  const pattern = new RegExp(escapeRegExp(needle), "giu");
  const segments: SnippetSegment[] = [];
  let cursor = 0;
  for (const match of snippet.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > cursor) {
      segments.push({ text: snippet.slice(cursor, index), highlighted: false });
    }
    segments.push({ text: match[0], highlighted: true });
    cursor = index + match[0].length;
  }
  if (cursor < snippet.length) {
    segments.push({ text: snippet.slice(cursor), highlighted: false });
  }
  return segments;
}

export function buildBrowseGroups(input: {
  browseEntries: ReadonlyArray<FilesystemBrowseEntry>;
  browseQuery: string;
  canBrowseUp: boolean;
  upIcon: ReactNode;
  directoryIcon: ReactNode;
  browseUp: () => void;
  browseTo: (name: string) => void;
}): CommandPaletteGroup[] {
  const items: CommandPaletteActionItem[] = [];

  if (input.canBrowseUp) {
    items.push({
      kind: "action",
      value: "browse:up",
      searchTerms: [input.browseQuery, ".."],
      title: "..",
      icon: input.upIcon,
      keepOpen: true,
      run: async () => {
        input.browseUp();
      },
    });
  }

  for (const entry of input.browseEntries) {
    items.push({
      kind: "action",
      value: `browse:${entry.fullPath}`,
      searchTerms: [input.browseQuery, entry.fullPath, entry.name],
      title: entry.name,
      icon: input.directoryIcon,
      keepOpen: true,
      run: async () => {
        input.browseTo(entry.name);
      },
    });
  }

  return [{ value: "directories", label: "Directories", items }];
}

export function getCommandPaletteMode(input: {
  currentView: CommandPaletteView | null;
  isBrowsing: boolean;
}): CommandPaletteMode {
  if (input.currentView) {
    return input.isBrowsing ? "submenu-browse" : "submenu";
  }
  return input.isBrowsing ? "root-browse" : "root";
}

export function buildRootGroups(input: {
  actionItems: ReadonlyArray<CommandPaletteActionItem | CommandPaletteSubmenuItem>;
  recentThreadItems: ReadonlyArray<CommandPaletteActionItem>;
}): CommandPaletteGroup[] {
  const groups: CommandPaletteGroup[] = [];
  if (input.actionItems.length > 0) {
    groups.push({ value: "actions", label: "Actions", items: input.actionItems });
  }
  if (input.recentThreadItems.length > 0) {
    groups.push({
      value: "recent-threads",
      label: "Recent Threads",
      items: input.recentThreadItems,
    });
  }
  return groups;
}

export function getCommandPaletteInputPlaceholder(mode: CommandPaletteMode): string {
  switch (mode) {
    case "root":
      return "Search commands, projects, and threads...";
    case "root-browse":
      return "Enter project path (e.g. ~/projects/my-app)";
    case "submenu":
      return "Search...";
    case "submenu-browse":
      return "Enter path (e.g. ~/projects/my-app)";
  }
}

/** Palette actions for the active thread's Markdown export (copy and save-as). */
export function buildThreadMarkdownActionItems(input: {
  readonly copy: () => Promise<void>;
  readonly save: () => Promise<void>;
  readonly copyIcon: ReactNode;
  readonly saveIcon: ReactNode;
}): CommandPaletteActionItem[] {
  return [
    {
      kind: "action",
      value: "action:copy-thread-markdown",
      searchTerms: [
        "copy thread as markdown",
        "copy",
        "markdown",
        "transcript",
        "export",
        "thread",
      ],
      title: "Copy thread as Markdown",
      icon: input.copyIcon,
      run: input.copy,
    },
    {
      kind: "action",
      value: "action:save-thread-markdown",
      searchTerms: ["save thread as md", "save", "markdown", "md", "export", "download", "thread"],
      title: "Save as .md…",
      icon: input.saveIcon,
      run: input.save,
    },
  ];
}
