/**
 * Handles a user message sent to a Commander group.
 *
 * For each member Commander whose work the message clearly relates to:
 * 1. post one short acknowledgment in the group;
 * 2. run the task as a hidden Commander turn and wait for it (the Commander is
 *    silent in the group while the work runs);
 * 3. post the result as a reply to the user's message, then leave a tapback on it.
 *
 * Only message and reaction events are written to the group. Tool calls and turn
 * activity stay in the Commander's own thread.
 *
 * @module commander/commanderGroupRouter
 */
import type {
  CommanderGroupEvent,
  CommanderGroupMessageEvent,
  CommanderGroupReactionEvent,
  CommanderGroupTapback,
} from "@sparky/contracts";

import {
  buildGroupTaskPrompt,
  cleanGroupReply,
  type CommanderFocus,
  GROUP_FAILURE_LINE,
  isRelevantToCommander,
  pickAckLine,
} from "./commanderGroupRelevance.ts";

export interface CommanderGroupRouterPorts {
  /** Member Commander ids of a group, or null when the group does not exist. */
  readonly membersOf: (groupId: string) => Promise<readonly string[] | null>;
  /** Name and thread title of an active Commander, or null when it is not active. */
  readonly focusOf: (commanderId: string) => Promise<CommanderFocus | null>;
  /** Persist one group event and push it to the group view. */
  readonly appendEvent: (event: CommanderGroupEvent) => Promise<void>;
  /** Run one hidden turn on a Commander and resolve with its reply. Rejects if the turn fails. */
  readonly ask: (commanderId: string, text: string) => Promise<string>;
  readonly newId: () => string;
  /** Current time as an ISO-8601 string. */
  readonly now: () => string;
}

export interface SendGroupMessageResult {
  /** The user's message, as persisted. */
  readonly event: CommanderGroupMessageEvent;
  /** Settles when every relevant Commander has finished its work and posted its result. */
  readonly done: Promise<void>;
}

export interface CommanderGroupRouter {
  readonly sendUserMessage: (input: { readonly groupId: string; readonly text: string }) => Promise<SendGroupMessageResult>;
}

/** Tapback left on the user's message once a Commander finishes its work. */
export const TAPBACK_ON_SUCCESS: CommanderGroupTapback = "like";
export const TAPBACK_ON_FAILURE: CommanderGroupTapback = "dislike";

export function makeCommanderGroupRouter(ports: CommanderGroupRouterPorts): CommanderGroupRouter {
  const handleCommander = async (
    groupId: string,
    userEvent: CommanderGroupMessageEvent,
    commanderId: string,
  ): Promise<void> => {
    const focus = await ports.focusOf(commanderId);
    if (!focus || !isRelevantToCommander(userEvent.text, focus)) return;

    await ports.appendEvent({
      type: "message",
      id: ports.newId(),
      groupId,
      author: { kind: "commander", commanderId },
      text: pickAckLine(userEvent.id),
      role: "ack",
      replyToId: userEvent.id,
      createdAt: ports.now(),
    });

    let replyText: string;
    let tapback: CommanderGroupTapback;
    try {
      const reply = cleanGroupReply(await ports.ask(commanderId, buildGroupTaskPrompt(userEvent.text)));
      replyText = reply.length > 0 ? reply : "Done.";
      tapback = TAPBACK_ON_SUCCESS;
    } catch {
      replyText = GROUP_FAILURE_LINE;
      tapback = TAPBACK_ON_FAILURE;
    }

    await ports.appendEvent({
      type: "message",
      id: ports.newId(),
      groupId,
      author: { kind: "commander", commanderId },
      text: replyText,
      role: "reply",
      replyToId: userEvent.id,
      createdAt: ports.now(),
    });
    const reaction: CommanderGroupReactionEvent = {
      type: "reaction",
      id: ports.newId(),
      groupId,
      targetMessageId: userEvent.id,
      commanderId,
      tapback,
      createdAt: ports.now(),
    };
    await ports.appendEvent(reaction);
  };

  return {
    sendUserMessage: async ({ groupId, text }) => {
      const trimmed = text.trim();
      if (trimmed.length === 0) {
        throw new Error("A group message cannot be empty.");
      }
      const members = await ports.membersOf(groupId);
      if (members === null) {
        throw new Error(`Commander group ${groupId} was not found.`);
      }
      const event: CommanderGroupMessageEvent = {
        type: "message",
        id: ports.newId(),
        groupId,
        author: { kind: "user" },
        text: trimmed,
        role: "user",
        replyToId: null,
        createdAt: ports.now(),
      };
      await ports.appendEvent(event);
      // Each Commander's work runs on its own. A failure in one never stops the others.
      const done = Promise.allSettled(
        members.map((commanderId) => handleCommander(groupId, event, commanderId)),
      ).then(() => undefined);
      return { event, done };
    },
  };
}

let registeredRouter: CommanderGroupRouter | null = null;

/** Register the router at startup. Until then, group messages are refused. */
export function registerCommanderGroupRouter(router: CommanderGroupRouter | null): void {
  registeredRouter = router;
}

/** Send a user message to a group through the registered router. Rejects when none is registered. */
export function sendCommanderGroupMessage(input: {
  readonly groupId: string;
  readonly text: string;
}): Promise<SendGroupMessageResult> {
  if (registeredRouter === null) {
    return Promise.reject(new Error("Commander groups are not available yet."));
  }
  return registeredRouter.sendUserMessage(input);
}
