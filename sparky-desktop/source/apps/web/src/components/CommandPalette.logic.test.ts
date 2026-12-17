import { describe, expect, it, vi } from "vite-plus/test";
import {
  EnvironmentId,
  MessageId,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
} from "@sparky/contracts";
import type { Thread } from "../types";
import {
  buildMessageSearchActionItems,
  buildThreadActionItems,
  buildThreadMarkdownActionItems,
  filterCommandPaletteGroups,
  getMessageSearchQuery,
  MESSAGE_SEARCH_GROUP_VALUE,
  splitSnippetByQuery,
  type CommandPaletteGroup,
} from "./CommandPalette.logic";

const LOCAL_ENVIRONMENT_ID = EnvironmentId.make("environment-local");
const PROJECT_ID = ProjectId.make("project-1");

function makeThread(overrides: Partial<Thread> = {}): Thread {
  return {
    id: ThreadId.make("thread-1"),
    environmentId: LOCAL_ENVIRONMENT_ID,
    projectId: PROJECT_ID,
    title: "Thread",
    modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5" },
    runtimeMode: "full-access",
    interactionMode: "default",
    session: null,
    messages: [],
    proposedPlans: [],
    createdAt: "2026-03-01T00:00:00.000Z",
    archivedAt: null,
    deletedAt: null,
    updatedAt: "2026-03-01T00:00:00.000Z",
    latestTurn: null,
    branch: null,
    worktreePath: null,
    checkpoints: [],
    activities: [],
    ...overrides,
  };
}

describe("buildThreadActionItems", () => {
  it("orders threads by most recent activity and formats timestamps from updatedAt", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-25T12:00:00.000Z"));

    try {
      const items = buildThreadActionItems({
        threads: [
          makeThread({
            id: ThreadId.make("thread-older"),
            title: "Older thread",
            updatedAt: "2026-03-24T12:00:00.000Z",
          }),
          makeThread({
            id: ThreadId.make("thread-newer"),
            title: "Newer thread",
            createdAt: "2026-03-20T00:00:00.000Z",
            updatedAt: "2026-03-20T00:00:00.000Z",
          }),
        ],
        projectTitleById: new Map([[PROJECT_ID, "Project"]]),
        sortOrder: "updated_at",
        icon: null,
        runThread: async (_thread) => undefined,
      });

      expect(items.map((item) => item.value)).toEqual([
        "thread:thread-older",
        "thread:thread-newer",
      ]);
      expect(items[0]?.timestamp).toBe("1d ago");
      expect(items[1]?.timestamp).toBe("5d ago");
    } finally {
      vi.useRealTimers();
    }
  });

  it("ranks thread title matches ahead of contextual project-name matches", () => {
    const threadItems = buildThreadActionItems({
      threads: [
        makeThread({
          id: ThreadId.make("thread-context-match"),
          title: "Fix navbar spacing",
          updatedAt: "2026-03-20T00:00:00.000Z",
        }),
        makeThread({
          id: ThreadId.make("thread-title-match"),
          title: "Project kickoff notes",
          createdAt: "2026-03-02T00:00:00.000Z",
          updatedAt: "2026-03-19T00:00:00.000Z",
        }),
      ],
      projectTitleById: new Map([[PROJECT_ID, "Project"]]),
      sortOrder: "updated_at",
      icon: null,
      runThread: async (_thread) => undefined,
    });

    const groups = filterCommandPaletteGroups({
      activeGroups: [],
      query: "project",
      isInSubmenu: false,
      projectSearchItems: [],
      threadSearchItems: threadItems,
    });

    expect(groups).toHaveLength(1);
    expect(groups[0]?.value).toBe("threads-search");
    expect(groups[0]?.items.map((item) => item.value)).toEqual([
      "thread:thread-title-match",
      "thread:thread-context-match",
    ]);
  });

  it("preserves thread project-name matches when there is no stronger title match", () => {
    const group: CommandPaletteGroup = {
      value: "threads-search",
      label: "Threads",
      items: [
        {
          kind: "action",
          value: "thread:project-context-only",
          searchTerms: ["Fix navbar spacing", "Project"],
          title: "Fix navbar spacing",
          description: "Project",
          icon: null,
          run: async () => undefined,
        },
      ],
    };

    const groups = filterCommandPaletteGroups({
      activeGroups: [group],
      query: "project",
      isInSubmenu: false,
      projectSearchItems: [],
      threadSearchItems: [],
    });

    expect(groups).toHaveLength(1);
    expect(groups[0]?.items.map((item) => item.value)).toEqual(["thread:project-context-only"]);
  });

  it("filters archived threads out of thread search items", () => {
    const items = buildThreadActionItems({
      threads: [
        makeThread({
          id: ThreadId.make("thread-active"),
          title: "Active thread",
          createdAt: "2026-03-02T00:00:00.000Z",
          updatedAt: "2026-03-19T00:00:00.000Z",
        }),
        makeThread({
          id: ThreadId.make("thread-archived"),
          title: "Archived thread",
          archivedAt: "2026-03-20T00:00:00.000Z",
          updatedAt: "2026-03-20T00:00:00.000Z",
        }),
      ],
      projectTitleById: new Map([[PROJECT_ID, "Project"]]),
      sortOrder: "updated_at",
      icon: null,
      runThread: async (_thread) => undefined,
    });

    expect(items.map((item) => item.value)).toEqual(["thread:thread-active"]);
  });
});

describe("buildThreadMarkdownActionItems", () => {
  it("returns copy and save-as actions that run their handlers", async () => {
    const copy = vi.fn(async () => {});
    const save = vi.fn(async () => {});
    const items = buildThreadMarkdownActionItems({
      copy,
      save,
      copyIcon: null,
      saveIcon: null,
    });

    expect(items.map((item) => item.value)).toEqual([
      "action:copy-thread-markdown",
      "action:save-thread-markdown",
    ]);
    expect(items.map((item) => item.title)).toEqual(["Copy thread as Markdown", "Save as .md…"]);

    await items[0]!.run();
    await items[1]!.run();
    expect(copy).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(1);
  });
});

describe("message search palette helpers", () => {
  it("only searches for 3+ character root queries", () => {
    expect(getMessageSearchQuery({ query: "ab", mode: "root" })).toBe("");
    expect(getMessageSearchQuery({ query: "  mig  ", mode: "root" })).toBe("mig");
    expect(getMessageSearchQuery({ query: "migration", mode: "submenu" })).toBe("");
    expect(getMessageSearchQuery({ query: ">migration", mode: "root" })).toBe("");
  });

  it("splits snippets into case-insensitive highlighted segments", () => {
    expect(splitSnippetByQuery("The Migration plan, migration again", "migration")).toEqual([
      { text: "The ", highlighted: false },
      { text: "Migration", highlighted: true },
      { text: " plan, ", highlighted: false },
      { text: "migration", highlighted: true },
      { text: " again", highlighted: false },
    ]);
    expect(splitSnippetByQuery("no match here", "zzz")).toEqual([
      { text: "no match here", highlighted: false },
    ]);
  });

  it("builds message items and keeps them out of the local text filter", () => {
    const messageItems = buildMessageSearchActionItems({
      hits: [
        {
          threadId: ThreadId.make("thread-msg"),
          messageId: MessageId.make("message-1"),
          snippet: "the migration plan",
          createdAt: "2026-03-01T10:00:00.000Z",
        },
      ],
      query: "migration",
      threadTitleById: new Map([["thread-msg", "Database work"]]),
      icon: null,
      renderSnippet: (snippet) => snippet,
      runMessage: vi.fn(async () => undefined),
    });

    expect(messageItems.map((item) => item.value)).toEqual(["message:thread-msg:message-1"]);

    const groups = filterCommandPaletteGroups({
      activeGroups: [],
      query: "zzz-no-local-match",
      isInSubmenu: false,
      projectSearchItems: [],
      threadSearchItems: [],
      messageSearchItems: messageItems,
    });
    expect(groups.map((group) => group.value)).toEqual([MESSAGE_SEARCH_GROUP_VALUE]);
    expect(groups[0]?.label).toBe("Messages");
  });
});

describe("repeated command palette filtering", () => {
  function search(terms: string[][], queries: string[]) {
    const items = terms.map((searchTerms, i) => ({
      kind: "action" as const,
      value: String(i),
      searchTerms,
      title: String(i),
      icon: null,
      run: async () => undefined,
    }));
    return queries.map((query) =>
      filterCommandPaletteGroups({
        activeGroups: [{ value: "actions", label: "Actions", items }],
        query,
        isInSubmenu: true,
        projectSearchItems: [],
        threadSearchItems: [],
      }).flatMap((group) => group.items.map((item) => item.value)),
    );
  }

  it("keeps joined matches, field priority, and input order across query edits", () => {
    expect(
      search(
        [
          ["Build", "Review"],
          ["BUILD REVIEW"],
          ["Build reviewer notes"],
          ["Build review details"],
          ["", "   ", "Build review"],
        ],
        ["Build", "  build   REVIEW ", ">review", "build review", "missing"],
      ),
    ).toEqual([
      ["0", "1", "2", "3", "4"],
      ["1", "2", "3", "4", "0"],
      ["1", "2", "3", "0", "4"],
      ["1", "2", "3", "4", "0"],
      [],
    ]);
  });

  it("uses the newest term arrays when the UI recreates an item", () => {
    const terms = [["İstanbul"], ["Σ Notes"]];
    expect(search(terms, ["i", "σ", "route"])).toEqual([["0"], ["1"], []]);
    expect(search([["Route"], terms[1]!], ["i", "σ", "route"])).toEqual([[], ["1"], ["0"]]);
  });
});
