/**
 * Posts trigger escalations into the Commander's chat (spec section 7).
 *
 * It uses the existing `thread.activity.append` orchestration command, the same
 * path the server uses for checkpoint failures, so no new message pathway is
 * added. The row lands in the Commander thread's timeline.
 *
 * @module commander/commanderChat
 */
import type {
  CommandId,
  EventId,
  OrchestrationCommand,
  ThreadId,
} from "@sparky/contracts";

import type { AgentOutcome } from "./agentStatusWatch.ts";
import type { TriggerResolution } from "./triggerPolicy.ts";

export interface CommanderChatPorts {
  /** Dispatch an orchestration command. Resolves once the command is accepted. */
  readonly dispatch: (command: OrchestrationCommand) => Promise<unknown>;
  readonly newCommandId: () => string;
  readonly newEventId: () => string;
  /** Current time as an ISO-8601 string. */
  readonly now: () => string;
}

export interface EscalationInput {
  readonly commanderId: string;
  readonly threadId: string;
  readonly triggerName: string;
  readonly resolution: TriggerResolution;
  readonly output: string;
}

const MAX_CHAT_OUTPUT_CHARS = 4_000;

/** Errors use the error tone. Failed retries use the info tone, since they are expected outcomes. */
export function toneFor(resolution: TriggerResolution): "error" | "info" {
  return resolution === "errored" ? "error" : "info";
}

export function summaryFor(input: { readonly triggerName: string; readonly resolution: TriggerResolution }): string {
  const verb =
    input.resolution === "errored"
      ? "failed with an error"
      : input.resolution === "failed"
        ? "did not meet the request"
        : "matched the request";
  return `Trigger "${input.triggerName}" ${verb}`;
}

/** Short label for a background thread, so the chat row can name it. */
export function agentLabel(threadId: string): string {
  return `Agent ${threadId.slice(0, 8)}`;
}

/** Summary line for an agent status row, for example "Agent 1a2b3c4d is blocked". */
export function agentOutcomeSummary(input: { readonly threadId: string; readonly outcome: AgentOutcome }): string {
  switch (input.outcome.kind) {
    case "finished":
      return `${agentLabel(input.threadId)} finished`;
    case "blocked":
      return `${agentLabel(input.threadId)} is blocked: ${input.outcome.reason}`;
    case "failed":
      return `${agentLabel(input.threadId)} failed: ${input.outcome.reason}`;
  }
}

export function makeCommanderChat(ports: CommanderChatPorts) {
  return {
    /** Posts one agent status (finished, blocked, or failed) to the Commander's chat. */
    showAgentOutcome: async (input: {
      readonly commanderId: string;
      readonly threadId: string;
      readonly outcome: AgentOutcome;
    }): Promise<void> => {
      const output = input.outcome.kind === "finished" ? input.outcome.output : "";
      const truncated =
        output.length > MAX_CHAT_OUTPUT_CHARS ? `${output.slice(0, MAX_CHAT_OUTPUT_CHARS)}... (truncated)` : output;
      // The activity row requires its own createdAt, so one timestamp serves both fields.
      const createdAt = ports.now();
      await ports.dispatch({
        type: "thread.activity.append",
        commandId: ports.newCommandId() as CommandId,
        threadId: input.commanderId as ThreadId,
        activity: {
          id: ports.newEventId() as EventId,
          tone: input.outcome.kind === "failed" ? "error" : input.outcome.kind === "blocked" ? "approval" : "info",
          kind: "commander.agent.status",
          summary: agentOutcomeSummary(input),
          payload: { threadId: input.threadId, outcome: input.outcome.kind, output: truncated },
          turnId: null,
          createdAt,
        },
        createdAt,
      } as OrchestrationCommand);
    },
    showInChat: async (input: EscalationInput): Promise<void> => {
      const output =
        input.output.length > MAX_CHAT_OUTPUT_CHARS
          ? `${input.output.slice(0, MAX_CHAT_OUTPUT_CHARS)}... (truncated)`
          : input.output;
      await ports.dispatch({
        type: "thread.activity.append",
        commandId: ports.newCommandId() as CommandId,
        threadId: input.commanderId as ThreadId,
        activity: {
          id: ports.newEventId() as EventId,
          tone: toneFor(input.resolution),
          kind: "commander.trigger.escalated",
          summary: summaryFor(input),
          payload: { threadId: input.threadId, output },
          turnId: null,
          createdAt: ports.now(),
        },
        createdAt: ports.now(),
      } as OrchestrationCommand);
    },
  };
}
