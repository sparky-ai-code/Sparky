/**
 * Composition for the Commander inbox turn path (spec section 3a).
 *
 * `makeStartCommanderTurn` starts one turn on the Commander thread through the
 * existing `thread.turn.start` command. `makeReportToInbox` adapts the trigger
 * runner's `reportToInbox` port to the inbox runner without blocking the trigger
 * runner on the Commander's turn.
 *
 * Every turn started here is hidden: its prompt and reply stay out of the chat.
 * That covers inbox turns and silent-retry follow-ups.
 *
 * @module commander/commanderTurnPort
 */
import {
  DEFAULT_PROVIDER_INTERACTION_MODE,
  DEFAULT_RUNTIME_MODE,
  type CommandId,
  type MessageId,
  type OrchestrationCommand,
  type ThreadId,
} from "@sparky/contracts";

import type { CommanderInboxRunner, CommanderInboxMessage } from "./commanderInboxRunner.ts";

export interface CommanderTurnPorts {
  readonly dispatch: (command: OrchestrationCommand) => Promise<unknown>;
  readonly newCommandId: () => string;
  /** Current time as an ISO-8601 string. */
  readonly now: () => string;
}

export function makeStartCommanderTurn(ports: CommanderTurnPorts) {
  return async (input: { readonly commanderId: string; readonly messageId: string; readonly text: string }) => {
    await ports.dispatch({
      type: "thread.turn.start",
      commandId: ports.newCommandId() as CommandId,
      threadId: input.commanderId as ThreadId,
      message: {
        messageId: input.messageId as MessageId,
        role: "user",
        text: input.text,
        attachments: [],
        // Commander-internal turn: its prompt and reply stay out of the chat.
        hidden: true,
      },
      runtimeMode: DEFAULT_RUNTIME_MODE,
      interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
      createdAt: ports.now(),
    } as OrchestrationCommand);
  };
}

/**
 * Returns a `reportToInbox` that enqueues and does not wait for the Commander's
 * turn. Errors are swallowed here, because the trigger runner has already
 * recorded the outcome in the activity log.
 */
export function makeReportToInbox(runner: CommanderInboxRunner, newMessageId: () => string) {
  return async (input: { readonly commanderId: string; readonly message: string }): Promise<void> => {
    const firstLine = input.message.split("\n")[0] ?? "Trigger result";
    const message: CommanderInboxMessage = {
      messageId: newMessageId(),
      source: "trigger",
      summary: firstLine.slice(0, 200),
      text: input.message,
    };
    void runner.send(input.commanderId, message).catch(() => undefined);
  };
}
