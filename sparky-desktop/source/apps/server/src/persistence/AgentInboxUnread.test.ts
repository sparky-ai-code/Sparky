import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { countAgentInboxMessages, drainAgentInbox, enqueueAgentInboxMessage } from "./AgentInbox.ts";
import { runMigrations } from "./Migrations.ts";
import * as NodeSqliteClient from "./NodeSqliteClient.ts";

const layer = it.layer(Layer.mergeAll(NodeSqliteClient.layerMemory()));

const queue = (recipientThreadId: string, inboxId: string) =>
  enqueueAgentInboxMessage({
    recipientThreadId,
    inboxId,
    sourceThreadId: "bg-1",
    sourceEnvironmentId: "env-1",
    message: "done",
    createdAt: "2026-12-10T10:00:00.000Z",
  });

layer("countAgentInboxMessages", (it) => {
  it.effect("counts only the unread messages of one recipient", () =>
    Effect.gen(function* () {
      yield* runMigrations();

      assert.strictEqual(yield* countAgentInboxMessages("cmd-a"), 0);

      yield* queue("cmd-a", "m1");
      yield* queue("cmd-a", "m2");
      yield* queue("cmd-x", "m3");
      assert.strictEqual(yield* countAgentInboxMessages("cmd-a"), 2);
      assert.strictEqual(yield* countAgentInboxMessages("cmd-x"), 1);
    }),
  );

  it.effect("drops to zero once the messages are read, so they are not counted again", () =>
    Effect.gen(function* () {
      yield* runMigrations();

      yield* queue("cmd-b", "m4");
      assert.strictEqual(yield* countAgentInboxMessages("cmd-b"), 1);

      const read = yield* drainAgentInbox("cmd-b");
      assert.strictEqual(read.length, 1);
      assert.strictEqual(yield* countAgentInboxMessages("cmd-b"), 0);
    }),
  );
});
