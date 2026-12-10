import { THREAD_MESSAGE_WINDOW_SIZE, type MessageId, type ThreadId } from "@sparky/contracts";
import { createEnvironmentCommand } from "@sparky/client-runtime/state/runtime";
import { ThreadSnapshotLoader } from "@sparky/client-runtime/state/threads";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { requirePreparedConnection } from "~/components/preview/threadCollaborationCommands";
import { connectionAtomRuntime } from "~/connection/runtime";

export class OlderThreadMessagesError extends Schema.TaggedErrorClass<OlderThreadMessagesError>()(
  "OlderThreadMessagesError",
  { message: Schema.String },
) {}

/**
 * Loads the page of messages that precedes `beforeMessageId`. Used when the
 * user scrolls above the loaded window of a long thread.
 */
export const loadOlderThreadMessages = createEnvironmentCommand(connectionAtomRuntime, {
  label: "thread-messages:load-older",
  execute: (input: { readonly threadId: ThreadId; readonly beforeMessageId: MessageId }) =>
    Effect.gen(function* () {
      const prepared = yield* requirePreparedConnection;
      const loader = yield* ThreadSnapshotLoader;
      return yield* loader.loadMessagePage(prepared, input.threadId, {
        beforeMessageId: input.beforeMessageId,
        limit: THREAD_MESSAGE_WINDOW_SIZE,
      });
    }).pipe(
      Effect.mapError(
        () => new OlderThreadMessagesError({ message: "Could not load older messages." }),
      ),
    ),
});
