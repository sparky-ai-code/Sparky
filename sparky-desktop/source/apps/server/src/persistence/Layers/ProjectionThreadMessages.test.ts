import { MessageId, ThreadId } from "@sparky/contracts";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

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
});
