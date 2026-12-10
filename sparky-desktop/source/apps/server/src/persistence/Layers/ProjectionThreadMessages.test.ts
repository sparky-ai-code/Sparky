import { MessageId, ThreadId } from "@sparky/contracts";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/unstable/sql/SqlClient";

import { ProjectionThreadMessageRepository } from "../Services/ProjectionThreadMessages.ts";
import { ProjectionThreadMessageRepositoryLive } from "./ProjectionThreadMessages.ts";
import { SqlitePersistenceMemory } from "./Sqlite.ts";

const layer = it.layer(
  ProjectionThreadMessageRepositoryLive.pipe(Layer.provideMerge(SqlitePersistenceMemory)),
);

layer("ProjectionThreadMessageRepository", (it) => {
  it.effect("appends streamed deltas without replacing the accumulated text", () =>
    Effect.gen(function* () {
      const repository = yield* ProjectionThreadMessageRepository;
      const threadId = ThreadId.make("thread-append-streaming-delta");
      const messageId = MessageId.make("message-append-streaming-delta");
      const createdAt = "2026-02-28T18:00:00.000Z";

      for (const [text, updatedAt] of [
        ["first ", "2026-02-28T18:00:01.000Z"],
        ["second ", "2026-02-28T18:00:02.000Z"],
        ["third", "2026-02-28T18:00:03.000Z"],
      ] as const) {
        yield* repository.appendStreamingDelta({
          messageId,
          threadId,
          turnId: null,
          role: "assistant",
          text,
          isStreaming: true,
          createdAt,
          updatedAt,
        });
      }

      const row = yield* repository.getByMessageId({ messageId });
      assert.equal(row._tag, "Some");
      if (row._tag === "Some") {
        assert.equal(row.value.text, "first second third");
        assert.equal(row.value.isStreaming, true);
        assert.equal(row.value.createdAt, createdAt);
      }
    }),
  );

  it.effect("preserves existing attachments when upsert omits attachments", () =>
    Effect.gen(function* () {
      const repository = yield* ProjectionThreadMessageRepository;
      const threadId = ThreadId.make("thread-preserve-attachments");
      const messageId = MessageId.make("message-preserve-attachments");
      const createdAt = "2026-02-28T19:00:00.000Z";
      const updatedAt = "2026-02-28T19:00:01.000Z";
      const persistedAttachments = [
        {
          type: "image" as const,
          id: "thread-preserve-attachments-att-1",
          name: "example.png",
          mimeType: "image/png",
          sizeBytes: 5,
        },
      ];

      yield* repository.upsert({
        messageId,
        threadId,
        turnId: null,
        role: "user",
        text: "initial",
        attachments: persistedAttachments,
        isStreaming: false,
        createdAt,
        updatedAt,
      });

      yield* repository.upsert({
        messageId,
        threadId,
        turnId: null,
        role: "user",
        text: "updated",
        isStreaming: false,
        createdAt,
        updatedAt: "2026-02-28T19:00:02.000Z",
      });

      const rows = yield* repository.listByThreadId({ threadId });
      assert.equal(rows.length, 1);
      assert.equal(rows[0]?.text, "updated");
      assert.deepEqual(rows[0]?.attachments, persistedAttachments);

      const rowById = yield* repository.getByMessageId({ messageId });
      assert.equal(rowById._tag, "Some");
      if (rowById._tag === "Some") {
        assert.equal(rowById.value.text, "updated");
        assert.deepEqual(rowById.value.attachments, persistedAttachments);
      }
    }),
  );

  it.effect("allows explicit attachment clearing with an empty array", () =>
    Effect.gen(function* () {
      const repository = yield* ProjectionThreadMessageRepository;
      const threadId = ThreadId.make("thread-clear-attachments");
      const messageId = MessageId.make("message-clear-attachments");
      const createdAt = "2026-02-28T19:10:00.000Z";

      yield* repository.upsert({
        messageId,
        threadId,
        turnId: null,
        role: "assistant",
        text: "with attachment",
        attachments: [
          {
            type: "image",
            id: "thread-clear-attachments-att-1",
            name: "example.png",
            mimeType: "image/png",
            sizeBytes: 5,
          },
        ],
        isStreaming: false,
        createdAt,
        updatedAt: "2026-02-28T19:10:01.000Z",
      });

      yield* repository.upsert({
        messageId,
        threadId,
        turnId: null,
        role: "assistant",
        text: "cleared",
        attachments: [],
        isStreaming: false,
        createdAt,
        updatedAt: "2026-02-28T19:10:02.000Z",
      });

      const rows = yield* repository.listByThreadId({ threadId });
      assert.equal(rows.length, 1);
      assert.equal(rows[0]?.text, "cleared");
      assert.deepEqual(rows[0]?.attachments, []);
    }),
  );

  it.effect("searches message text across threads with a case-insensitive snippet", () =>
    Effect.gen(function* () {
      const repository = yield* ProjectionThreadMessageRepository;
      const threadA = ThreadId.make("thread-search-a");
      const threadB = ThreadId.make("thread-search-b");
      const base = {
        turnId: null,
        role: "assistant" as const,
        isStreaming: false,
        createdAt: "2026-03-01T10:00:00.000Z",
      };

      yield* repository.upsert({
        ...base,
        messageId: MessageId.make("message-search-a"),
        threadId: threadA,
        text: "Line one\nThe Migration plan covers the orders table.",
        updatedAt: "2026-03-01T10:00:01.000Z",
      });
      yield* repository.upsert({
        ...base,
        messageId: MessageId.make("message-search-b"),
        threadId: threadB,
        text: "Unrelated reply about deployments.",
        updatedAt: "2026-03-01T10:00:02.000Z",
      });

      const hits = yield* repository.searchByText({ query: "migration", limit: 10 });
      assert.equal(hits.length, 1);
      assert.equal(hits[0]?.threadId, threadA);
      assert.equal(hits[0]?.messageId, MessageId.make("message-search-a"));
      assert.ok((hits[0]?.snippet ?? "").includes("Migration plan"));
      assert.ok(!(hits[0]?.snippet ?? "").includes("\n"));

      const empty = yield* repository.searchByText({ query: "", limit: 10 });
      assert.equal(empty.length, 0);
    }),
  );

  it.effect("matches LIKE wildcard characters literally", () =>
    Effect.gen(function* () {
      const repository = yield* ProjectionThreadMessageRepository;
      const threadId = ThreadId.make("thread-search-wildcards");
      const base = {
        threadId,
        turnId: null,
        role: "user" as const,
        isStreaming: false,
        createdAt: "2026-03-02T10:00:00.000Z",
      };

      yield* repository.upsert({
        ...base,
        messageId: MessageId.make("message-search-percent"),
        text: "Coverage is 100% done",
        updatedAt: "2026-03-02T10:00:01.000Z",
      });
      yield* repository.upsert({
        ...base,
        messageId: MessageId.make("message-search-plain"),
        text: "Coverage is 1000 done",
        updatedAt: "2026-03-02T10:00:02.000Z",
      });

      const hits = yield* repository.searchByText({ query: "100%", limit: 10 });
      assert.equal(hits.length, 1);
      assert.equal(hits[0]?.messageId, MessageId.make("message-search-percent"));
    }),
  );

  it.effect("matches non-ASCII text with Unicode-aware case folding", () =>
    Effect.gen(function* () {
      const repository = yield* ProjectionThreadMessageRepository;
      const threadId = ThreadId.make("thread-search-unicode");

      yield* repository.upsert({
        messageId: MessageId.make("message-search-unicode"),
        threadId,
        turnId: null,
        role: "assistant",
        text: "Über Schema notes",
        isStreaming: false,
        createdAt: "2026-03-03T09:00:00.000Z",
        updatedAt: "2026-03-03T09:00:01.000Z",
      });

      const lower = yield* repository.searchByText({ query: "über", limit: 10 });
      assert.equal(lower.length, 1);
      assert.equal(lower[0]?.messageId, MessageId.make("message-search-unicode"));
      assert.ok((lower[0]?.snippet ?? "").includes("Über Schema"));

      const upper = yield* repository.searchByText({ query: "ÜBER", limit: 10 });
      assert.equal(upper.length, 1);
    }),
  );

  it.effect("matches ASCII k and s against their Unicode case equivalents", () =>
    Effect.gen(function* () {
      const repository = yield* ProjectionThreadMessageRepository;
      const threadId = ThreadId.make("thread-search-case-equivalents");

      yield* repository.upsert({
        messageId: MessageId.make("message-search-kelvin"),
        threadId,
        turnId: null,
        role: "assistant",
        text: "Kelvin unit notes",
        isStreaming: false,
        createdAt: "2026-03-05T09:00:00.000Z",
        updatedAt: "2026-03-05T09:00:01.000Z",
      });
      yield* repository.upsert({
        messageId: MessageId.make("message-search-long-s"),
        threadId,
        turnId: null,
        role: "assistant",
        text: "ſearch index notes",
        isStreaming: false,
        createdAt: "2026-03-05T09:00:02.000Z",
        updatedAt: "2026-03-05T09:00:03.000Z",
      });

      const kelvin = yield* repository.searchByText({ query: "kelvin", limit: 10 });
      assert.equal(kelvin.length, 1);
      assert.equal(kelvin[0]?.messageId, MessageId.make("message-search-kelvin"));

      const search = yield* repository.searchByText({ query: "search", limit: 10 });
      assert.equal(search.length, 1);
      assert.equal(search[0]?.messageId, MessageId.make("message-search-long-s"));
    }),
  );

  it.effect("pages through candidate rows and keeps newest-first order across pages", () =>
    Effect.gen(function* () {
      const repository = yield* ProjectionThreadMessageRepository;
      const threadId = ThreadId.make("thread-search-paging");
      const rowCount = 210;

      for (let index = 0; index < rowCount; index += 1) {
        const stamp = String(index).padStart(3, "0");
        // One second per row, formatted as ISO text (10:00:00 through 10:03:29).
        const minutes = String(Math.floor(index / 60)).padStart(2, "0");
        const seconds = String(index % 60).padStart(2, "0");
        const createdAt = `2026-03-06T10:${minutes}:${seconds}.000Z`;
        yield* repository.upsert({
          messageId: MessageId.make(`message-search-paging-${stamp}`),
          threadId,
          turnId: null,
          role: "assistant",
          text: `paged-search row ${stamp}`,
          isStreaming: false,
          createdAt,
          updatedAt: createdAt,
        });
      }

      const all = yield* repository.searchByText({ query: "paged-search", limit: 250 });
      assert.equal(all.length, rowCount);
      assert.equal(all[0]?.messageId, MessageId.make("message-search-paging-209"));
      assert.equal(all[rowCount - 1]?.messageId, MessageId.make("message-search-paging-000"));

      // The limit is reached inside the second page.
      const limited = yield* repository.searchByText({ query: "paged-search", limit: 205 });
      assert.equal(limited.length, 205);
      assert.equal(limited[204]?.messageId, MessageId.make("message-search-paging-005"));
    }),
  );

  it.effect("excludes archived, deleted, and hidden threads before applying the limit", () =>
    Effect.gen(function* () {
      const repository = yield* ProjectionThreadMessageRepository;
      const sql = yield* SqlClient.SqlClient;

      const insertThread = (
        threadId: string,
        options: {
          readonly archivedAt?: string;
          readonly deletedAt?: string;
          readonly hidden?: boolean;
        },
      ) =>
        sql`
          INSERT INTO projection_threads (
            thread_id,
            project_id,
            title,
            model_selection_json,
            runtime_mode,
            interaction_mode,
            branch,
            worktree_path,
            latest_turn_id,
            latest_user_message_at,
            pending_approval_count,
            pending_user_input_count,
            has_actionable_proposed_plan,
            created_at,
            updated_at,
            deleted_at,
            archived_at,
            hidden
          )
          VALUES (
            ${threadId},
            'project-search-filter',
            'Search filter thread',
            '{"provider":"codex","model":"gpt-5-codex"}',
            'full-access',
            'default',
            NULL,
            NULL,
            NULL,
            NULL,
            0,
            0,
            0,
            '2026-03-04T09:00:00.000Z',
            '2026-03-04T09:00:00.000Z',
            ${options.deletedAt ?? null},
            ${options.archivedAt ?? null},
            ${options.hidden === true ? 1 : 0}
          )
        `;

      yield* insertThread("thread-filter-active", {});
      yield* insertThread("thread-filter-archived", { archivedAt: "2026-03-04T09:30:00.000Z" });
      yield* insertThread("thread-filter-deleted", { deletedAt: "2026-03-04T09:30:00.000Z" });
      yield* insertThread("thread-filter-hidden", { hidden: true });

      const base = {
        turnId: null,
        role: "assistant" as const,
        isStreaming: false,
        createdAt: "2026-03-04T10:00:00.000Z",
      };
      // The active-thread match is the oldest, so every inactive match ranks ahead of it.
      yield* repository.upsert({
        ...base,
        messageId: MessageId.make("message-filter-active"),
        threadId: ThreadId.make("thread-filter-active"),
        text: "ledger entry alpha",
        updatedAt: "2026-03-04T10:00:01.000Z",
      });
      for (const [index, threadId] of [
        "thread-filter-archived",
        "thread-filter-deleted",
        "thread-filter-hidden",
      ].entries()) {
        yield* repository.upsert({
          ...base,
          messageId: MessageId.make(`message-filter-inactive-${index}`),
          threadId: ThreadId.make(threadId),
          text: "ledger entry inactive",
          updatedAt: `2026-03-04T10:00:0${index + 2}.000Z`,
        });
      }

      // A hidden (Commander-internal) message in the active thread is newest of all.
      yield* repository.upsert({
        ...base,
        messageId: MessageId.make("message-filter-hidden-message"),
        threadId: ThreadId.make("thread-filter-active"),
        text: "ledger entry internal",
        hidden: true,
        updatedAt: "2026-03-04T10:00:09.000Z",
      });

      const hits = yield* repository.searchByText({ query: "ledger", limit: 1 });
      assert.equal(hits.length, 1);
      assert.equal(hits[0]?.threadId, ThreadId.make("thread-filter-active"));
      assert.equal(hits[0]?.messageId, MessageId.make("message-filter-active"));
    }),
  );
});
