/**
 * The user's tapbacks on group messages (commanderGroup.react).
 *
 * A tapback is stored as a reaction event in the group transcript. Tapping the same
 * tapback on the same message again stores a removal event (`removed: true`), so the
 * transcript stays append-only and every client can rebuild the current state.
 *
 * @module commander/commanderGroupReactions
 */
import type {
  CommanderGroupEvent,
  CommanderGroupReactionEvent,
  CommanderGroupReactInput,
} from "@sparky/contracts";

export interface CommanderGroupReactionPorts {
  readonly groupExists: (groupId: string) => Promise<boolean>;
  /** Every stored event of a group, oldest first. */
  readonly listEvents: (groupId: string) => Promise<readonly CommanderGroupEvent[]>;
  /** Persist one event and push it to the group view. */
  readonly appendEvent: (event: CommanderGroupEvent) => Promise<void>;
  readonly newId: () => string;
  /** Current time as an ISO-8601 string. */
  readonly now: () => string;
}

/**
 * True when the user's tapback is currently on the message. The last user reaction
 * of that kind decides: an added event turns it on, a removal turns it off.
 */
export function isUserTapbackActive(
  events: readonly CommanderGroupEvent[],
  messageId: string,
  tapback: CommanderGroupReactionEvent["tapback"],
): boolean {
  let active = false;
  for (const event of events) {
    if (event.type !== "reaction" || event.commanderId !== null) continue;
    if (event.targetMessageId !== messageId || event.tapback !== tapback) continue;
    active = event.removed !== true;
  }
  return active;
}

// Tapbacks on one group are read and then appended. Two quick taps must not both read
// "not active" and both add, so each group's taps run one at a time.
const tapQueues = new Map<string, Promise<unknown>>();

function inTapQueue<T>(groupId: string, work: () => Promise<T>): Promise<T> {
  const previous = tapQueues.get(groupId) ?? Promise.resolve();
  const next = previous.then(work, work);
  const tail = next.catch(() => undefined);
  tapQueues.set(groupId, tail);
  void tail.then(() => {
    if (tapQueues.get(groupId) === tail) tapQueues.delete(groupId);
  });
  return next;
}

/** Toggle the user's tapback on a message and store the resulting event. */
export function reactToCommanderGroupMessage(
  ports: CommanderGroupReactionPorts,
  input: CommanderGroupReactInput,
): Promise<CommanderGroupReactionEvent> {
  const { groupId, messageId, emoji } = input;
  return inTapQueue(groupId, async () => {
    if (!(await ports.groupExists(groupId))) {
      throw new Error(`Commander group ${groupId} was not found.`);
    }
    const events = await ports.listEvents(groupId);
    const target = events.some((event) => event.type === "message" && event.id === messageId);
    if (!target) {
      throw new Error(`Message ${messageId} was not found in Commander group ${groupId}.`);
    }
    const removing = isUserTapbackActive(events, messageId, emoji);
    const reaction: CommanderGroupReactionEvent = {
      type: "reaction",
      id: ports.newId(),
      groupId,
      targetMessageId: messageId,
      commanderId: null,
      tapback: emoji,
      ...(removing ? { removed: true } : {}),
      createdAt: ports.now(),
    };
    await ports.appendEvent(reaction);
    return reaction;
  });
}
